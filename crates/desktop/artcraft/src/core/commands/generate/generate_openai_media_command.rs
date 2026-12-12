use super::openai_media::{openai_client, request_media, Generation, API_ROOT};
use crate::core::providers::credentials::payload::provider_credential_payload::ProviderCredentialPayload;
use crate::core::providers::credentials::provider_credential_key::ProviderCredentialKey;
use crate::core::providers::credentials::provider_credential_loading_cache::ProviderCredentialLoadingCache;
use crate::core::state::app_preferences::app_preferences_manager::AppPreferencesManager;
use crate::core::state::app_preferences::preferred_download_filename::DownloadFilenameParts;
use crate::core::state::data_dir::app_data_root::AppDataRoot;
use crate::core::utils::download_url_to_user_download_dir::persist_download;
use chrono::Local;
use std::io::Write;
use std::path::PathBuf;
use tauri::State;
use tempfile::NamedTempFile;

#[tauri::command]
pub async fn generate_openai_media_command(
  request: Generation,
  credentials: State<'_, ProviderCredentialLoadingCache>,
  app_prefs: State<'_, AppPreferencesManager>,
  app_data_root: State<'_, AppDataRoot>,
) -> Result<PathBuf, String> {
  let Some(ProviderCredentialPayload::ApiKey(key)) = credentials
    .get_credentials(ProviderCredentialKey::OpenAiApiKey)
    .map_err(|_| "Could not read the saved OpenAI API key.")?
  else {
    return Err("Save an OpenAI API key first.".into());
  };
  if key.as_str().is_empty() {
    return Err("Save an OpenAI API key first.".into());
  }
  let (endpoint, body, model, extension) = request.parameters()?;
  let prefs = app_prefs.get_clone().map_err(|_| "Could not read download settings.")?;
  let directory = prefs.preferred_download_directory.download_directory(&app_data_root);
  let filename = prefs.preferred_download_filename.build_filename(&DownloadFilenameParts {
    model_slug: model,
    download_time: Local::now(),
    maybe_batch_index: None,
    extension,
  });
  // Check write access before sending a billable request.
  tokio::fs::create_dir_all(&directory).await.map_err(|_| "Could not create the download folder.")?;
  let mut file = NamedTempFile::new_in(&directory).map_err(|_| "Could not write to the download folder.")?;
  let client = openai_client()?;
  let media = request_media(&client, API_ROOT, key.as_str(), &request, endpoint, body).await?;
  file.write_all(&media).map_err(|_| "Could not write the generated file.")?;
  persist_download(file, &directory, &filename).map_err(|_| "Could not save the generated file.".into())
}
