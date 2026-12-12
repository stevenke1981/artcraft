use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{redirect::Policy, Client, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

pub(super) const API_ROOT: &str = "https://api.openai.com/v1";
const IMAGE_MODEL: &str = "gpt-image-2";
const SPEECH_MODEL: &str = "gpt-4o-mini-tts";

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Generation {
  Image { prompt: String },
  Speech { text: String, voice: String },
}

#[derive(Deserialize)]
struct ImagesResponse {
  data: Vec<ImageData>,
}

#[derive(Deserialize)]
struct ImageData {
  b64_json: String,
}

pub(super) fn openai_client() -> Result<Client, String> {
  Client::builder()
    .redirect(Policy::none())
    .timeout(Duration::from_secs(300))
    .build()
    .map_err(|_| "Could not initialize the OpenAI connection.".into())
}

pub(super) async fn request_media(
  client: &Client,
  api_root: &str,
  api_key: &str,
  request: &Generation,
  endpoint: &str,
  body: Value,
) -> Result<Vec<u8>, String> {
  let response = client.post(format!("{api_root}/{endpoint}")).bearer_auth(api_key)
    .json(&body).send().await.map_err(|_| "The connection to OpenAI failed or timed out.")?;
  let status = response.status();
  if !status.is_success() {
    return Err(match status {
      StatusCode::UNAUTHORIZED => "OpenAI rejected this API key. Replace it and try again.".into(),
      StatusCode::FORBIDDEN => "Check your OpenAI project's model access and organization verification.".into(),
      StatusCode::TOO_MANY_REQUESTS => "OpenAI reported a rate or quota limit. Check your project's limits and billing.".into(),
      _ => format!("OpenAI rejected the request (HTTP {}).", status.as_u16()),
    });
  }
  let bytes = response.bytes().await.map_err(|_| "Could not read the OpenAI response.")?;
  match request {
    Generation::Image { .. } => decode_image(&bytes),
    Generation::Speech { .. } if bytes.is_empty() => Err("OpenAI returned an empty audio file.".into()),
    Generation::Speech { .. } if is_mp3(&bytes) => Ok(bytes.to_vec()),
    Generation::Speech { .. } => Err("OpenAI returned an invalid MP3.".into()),
  }
}

fn is_mp3(bytes: &[u8]) -> bool {
  bytes.len() >= 10 && (
    bytes.starts_with(b"ID3")
      || (bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0 && bytes[1] & 0x06 == 0x02)
  )
}

impl Generation {
  pub(super) fn parameters(&self) -> Result<(&'static str, Value, &'static str, &'static str), String> {
    match self {
      Self::Image { prompt } if !prompt.trim().is_empty() => Ok((
        "images/generations", json!({ "model": IMAGE_MODEL, "prompt": prompt.trim(),
          "size": "1024x1024", "output_format": "png", "n": 1 }), IMAGE_MODEL, "png",
      )),
      Self::Speech { text, voice } if !text.trim().is_empty() && text.trim().chars().count() <= 4096 => Ok((
        "audio/speech", json!({ "model": SPEECH_MODEL, "input": text.trim(),
          "voice": voice, "response_format": "mp3" }), SPEECH_MODEL, "mp3",
      )),
      Self::Speech { .. } => Err("Enter between 1 and 4096 characters for speech.".into()),
      Self::Image { .. } => Err("Enter an image description.".into()),
    }
  }
}

fn decode_image(bytes: &[u8]) -> Result<Vec<u8>, String> {
  let response: ImagesResponse = serde_json::from_slice(bytes).map_err(|_| "OpenAI returned invalid image data.")?;
  let image = response.data.first().ok_or("OpenAI returned no image.")?;
  let png = STANDARD.decode(&image.b64_json).map_err(|_| "OpenAI returned invalid image data.")?;
  if !png.starts_with(b"\x89PNG\r\n\x1a\n") {
    return Err("OpenAI returned an invalid PNG.".into());
  }
  Ok(png)
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::io::{BufRead, BufReader, Read, Write};
  use std::net::TcpListener;
  use std::thread;


  #[test]
  fn rejects_overlong_speech_and_counts_multibyte_characters_once() {
    let speech = |length| Generation::Speech { text: "語".repeat(length), voice: "coral".into() };
    assert!(speech(4096).parameters().is_ok());
    assert!(speech(4097).parameters().is_err());
  }

  #[test]
  fn rejects_empty_and_malformed_image_payloads() {
    for response in [r#"{"data":[]}"#, r#"{"data":[{"b64_json":""}]}"#, r#"{"data":[{"b64_json":"!"}]}"#] {
      assert!(decode_image(response.as_bytes()).is_err());
    }
  }
  mod http {
    use super::*;

    #[tokio::test]
    async fn sends_image_request_and_decodes_png() {
      let png = b"\x89PNG\r\n\x1a\n";
      let response = json!({ "data": [{ "b64_json": STANDARD.encode(png) }] }).to_string();

      let (result, path, body) = mock_request(
        Generation::Image { prompt: " Garden ".into() }, "200 OK", response.as_bytes(),
      ).await;

      assert_eq!(path, "POST /v1/images/generations HTTP/1.1");
      assert_eq!(body["model"], IMAGE_MODEL);
      assert_eq!(body["prompt"], "Garden");
      assert_eq!(body["output_format"], "png");
      assert_eq!(result.unwrap(), png);
    }

    #[tokio::test]
    async fn sends_speech_request_and_preserves_audio_bytes() {
      let mp3 = b"ID3\x04\x00\x00\x00\x00\x00\x00";
      let (result, path, body) = mock_request(
        Generation::Speech { text: " Hello ".into(), voice: "coral".into() }, "200 OK", mp3,
      ).await;

      assert_eq!(path, "POST /v1/audio/speech HTTP/1.1");
      assert_eq!(body["model"], SPEECH_MODEL);
      assert_eq!(body["input"], "Hello");
      assert_eq!(body["voice"], "coral");
      assert_eq!(body["response_format"], "mp3");
      assert_eq!(result.unwrap(), mp3);
    }

    #[tokio::test]
    async fn reports_authentication_failure_without_echoing_provider_body() {
      let (result, _, _) = mock_request(
        Generation::Image { prompt: "Garden".into() },
        "401 Unauthorized",
        br#"{"error":"provider diagnostic text"}"#,
      ).await;

      assert_eq!(result.unwrap_err(), "OpenAI rejected this API key. Replace it and try again.");
    }

    #[tokio::test]
    async fn rejects_a_non_audio_success_body() {
      let (result, _, _) = mock_request(
        Generation::Speech { text: "Hello".into(), voice: "coral".into() },
        "200 OK",
        br#"{"error":"unexpected JSON response"}"#,
      ).await;

      assert_eq!(result.unwrap_err(), "OpenAI returned an invalid MP3.");
    }
  }

  async fn mock_request(
    request: Generation,
    status: &'static str,
    response: &[u8],
  ) -> (Result<Vec<u8>, String>, String, Value) {
    let response = response.to_vec();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let api_root = format!("http://{}/v1", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
      let (mut socket, _) = listener.accept().unwrap();
      socket.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
      let mut reader = BufReader::new(&mut socket);
      let mut request_line = String::new();
      reader.read_line(&mut request_line).unwrap();
      let mut headers = String::new();
      loop {
        let mut line = String::new();
        assert_ne!(reader.read_line(&mut line).unwrap(), 0);
        if line == "\r\n" {
          break;
        }
        headers.push_str(&line);
      }
      let headers = headers.to_ascii_lowercase();
      assert!(headers.lines().any(|line| line == "authorization: bearer test-key"));
      let length = headers.lines()
        .find_map(|line| line.strip_prefix("content-length:"))
        .unwrap().trim().parse().unwrap();
      let mut body = vec![0; length];
      reader.read_exact(&mut body).unwrap();
      write!(
        socket, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", response.len(),
      ).unwrap();
      socket.write_all(&response).unwrap();
      (request_line.trim().to_owned(), serde_json::from_slice::<Value>(&body).unwrap())
    });

    let client = openai_client().unwrap();
    let (endpoint, body, _, _) = request.parameters().unwrap();
    let result = request_media(&client, &api_root, "test-key", &request, endpoint, body).await;
    let (path, body) = server.join().unwrap();
    (result, path, body)
  }

}
