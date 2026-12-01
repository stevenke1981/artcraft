import { invoke } from "@tauri-apps/api/core";

const provider_credential = "openai_api_key";

export type OpenAIMediaRequest =
  | { kind: "image"; prompt: string }
  | { kind: "speech"; text: string; voice: string };

export const HasOpenAIApiKey = () =>
  invoke<boolean>("has_openai_api_key_command");

export const SaveOpenAIApiKey = (api_key: string) =>
  invoke("provider_set_api_key_command", {
    request: { provider_credential, api_key },
  });

export const ClearOpenAIApiKey = () =>
  invoke("provider_clear_command", { request: { provider_credential } });

export const GenerateOpenAIMedia = (request: OpenAIMediaRequest) =>
  invoke<string>("generate_openai_media_command", { request });
