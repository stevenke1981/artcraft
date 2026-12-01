use crate::core::providers::credentials::payload::provider_credential_payload::ProviderCredentialPayload;
use crate::core::providers::credentials::provider_credential_key::ProviderCredentialKey;
use crate::core::providers::credentials::provider_credential_loading_cache::ProviderCredentialLoadingCache;
use tauri::State;

#[tauri::command]
pub fn has_openai_api_key_command(credentials: State<'_, ProviderCredentialLoadingCache>) -> Result<bool, String> {
  credentials.get_credentials(ProviderCredentialKey::OpenAiApiKey)
    .map(|credential| matches!(credential, Some(ProviderCredentialPayload::ApiKey(key)) if !key.as_str().is_empty()))
    .map_err(|_| "Could not read the saved OpenAI API key.".to_string())
}
