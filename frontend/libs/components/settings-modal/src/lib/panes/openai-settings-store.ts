import {
  ClearOpenAIApiKey,
  GenerateOpenAIMedia,
  HasOpenAIApiKey,
  SaveOpenAIApiKey,
  type OpenAIMediaRequest,
} from "@storyteller/tauri-api";
import { create } from "zustand";

type MediaKind = OpenAIMediaRequest["kind"];
type Operation = "check" | "save" | "remove" | MediaKind;

interface OpenAISettingsState {
  hasKey: boolean | null;
  operation: Operation | null;
  message: string;
  error: { operation: Operation; message: string } | null;
  paths: Partial<Record<MediaKind, string>>;
}

// Keep in-flight operations and their results available after closing Settings.
export const useOpenAISettingsStore = create<OpenAISettingsState>(() => ({
  hasKey: null,
  operation: null,
  message: "",
  error: null,
  paths: {},
}));

async function run(
  operation: Operation,
  action: () => Promise<void>,
  onError: (error: unknown) => string,
) {
  const store = useOpenAISettingsStore;
  if (store.getState().operation) return;
  store.setState({ operation, message: "", error: null });
  try {
    await action();
  } catch (error) {
    store.setState({ error: { operation, message: onError(error) } });
  } finally {
    store.setState({ operation: null });
  }
}

export function checkOpenAIKey() {
  return run(
    "check",
    async () => {
      useOpenAISettingsStore.setState({ hasKey: await HasOpenAIApiKey() });
    },
    () => "Could not check the saved API key.",
  );
}

export function saveOpenAIKey(apiKey: string) {
  return run(
    "save",
    async () => {
      await SaveOpenAIApiKey(apiKey);
      useOpenAISettingsStore.setState({
        hasKey: true,
        message: "API key saved.",
      });
    },
    () => "Could not save the API key.",
  );
}

export function removeOpenAIKey() {
  return run(
    "remove",
    async () => {
      await ClearOpenAIApiKey();
      useOpenAISettingsStore.setState({
        hasKey: false,
        message: "API key removed.",
      });
    },
    () => "Could not remove the API key.",
  );
}

export function createOpenAIMedia(request: OpenAIMediaRequest) {
  if (useOpenAISettingsStore.getState().hasKey !== true) return;
  return run(
    request.kind,
    async () => {
      const path = await GenerateOpenAIMedia(request);
      useOpenAISettingsStore.setState(({ paths }) => ({
        paths: { ...paths, [request.kind]: path },
        message: request.kind === "image" ? "Image saved." : "Speech saved.",
      }));
    },
    (error) => (typeof error === "string" ? error : "Could not create media."),
  );
}
