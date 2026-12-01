import { convertFileSrc } from "@tauri-apps/api/core";
import { Button } from "@storyteller/ui-button";
import { useEffect, useId, useState } from "react";
import {
  checkOpenAIKey,
  createOpenAIMedia,
  removeOpenAIKey,
  saveOpenAIKey,
  useOpenAISettingsStore,
} from "./openai-settings-store";

const VOICES = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
  "marin",
  "cedar",
];
const SPEECH_CHARACTER_LIMIT = 4096;
const FIELD_CLASS =
  "w-full rounded border border-ui-panel-border bg-ui-modal px-2 py-1.5 text-base-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

const BUSY_MESSAGES = {
  check: "Checking for a saved API key…",
  save: "Saving the API key…",
  remove: "Removing the API key…",
  image: "Creating an image…",
  speech: "Creating speech…",
};

export function OpenAISettingsPane() {
  const id = useId();
  const { hasKey, operation, message, error, paths } = useOpenAISettingsStore();
  const [apiKey, setApiKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [text, setText] = useState("");
  const [voice, setVoice] = useState("coral");

  useEffect(() => {
    if (useOpenAISettingsStore.getState().hasKey === null) {
      void checkOpenAIKey();
    }
  }, []);

  const busy = operation !== null;
  const canGenerate = hasKey === true && !busy;
  const speechLength = Array.from(text.trim()).length;

  return (
    <div className="flex flex-col gap-4 pt-3 text-base-fg">
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !apiKey.trim()) return;
          void saveOpenAIKey(apiKey.trim());
          setApiKey("");
        }}
      >
        <label htmlFor={`${id}-key`} className="block font-medium">
          OpenAI API key
        </label>
        <p id={`${id}-key-storage`}>
          ArtCraft stores the API key locally on this device.
        </p>
        <p id={`${id}-key-status`}>
          {hasKey === null
            ? "Saved key status unknown."
            : hasKey
              ? "A key is configured."
              : "No API key saved."}
        </p>
        <input
          id={`${id}-key`}
          type="password"
          value={apiKey}
          autoComplete="off"
          spellCheck={false}
          className={FIELD_CLASS}
          disabled={busy}
          aria-describedby={`${id}-key-storage ${id}-key-status`}
          onChange={(event) => setApiKey(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !apiKey.trim()}>
            {hasKey ? "Replace key" : "Save key"}
          </Button>
          {hasKey && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void removeOpenAIKey()}
            >
              Remove key
            </Button>
          )}
          {hasKey === null && operation !== "check" && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void checkOpenAIKey()}
            >
              Check key status
            </Button>
          )}
        </div>
        {error &&
          error.operation !== "image" &&
          error.operation !== "speech" && <p role="alert">{error.message}</p>}
      </form>

      <p>
        Generation uses your OpenAI account and saves files to your ArtCraft
        download folder.
      </p>
      <div role="status">{operation ? BUSY_MESSAGES[operation] : message}</div>

      <section
        className="space-y-2 border-t border-ui-panel-border pt-3"
        aria-labelledby={`${id}-image-heading`}
      >
        <h3 id={`${id}-image-heading`} className="font-semibold">
          Image
        </h3>
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (canGenerate && prompt.trim()) {
              void createOpenAIMedia({ kind: "image", prompt: prompt.trim() });
            }
          }}
        >
          <label htmlFor={`${id}-prompt`} className="block">
            Image description
          </label>
          <textarea
            id={`${id}-prompt`}
            className={FIELD_CLASS}
            rows={3}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <Button type="submit" disabled={!canGenerate || !prompt.trim()}>
            {operation === "image" ? "Creating image…" : "Create image"}
          </Button>
        </form>
        {error?.operation === "image" && <p role="alert">{error.message}</p>}
        {paths.image && (
          <MediaPreview key={paths.image} kind="image" path={paths.image} />
        )}
      </section>

      <section
        className="space-y-2 border-t border-ui-panel-border pt-3"
        aria-labelledby={`${id}-speech-heading`}
      >
        <h3 id={`${id}-speech-heading`} className="font-semibold">
          Speech
        </h3>
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              canGenerate &&
              speechLength > 0 &&
              speechLength <= SPEECH_CHARACTER_LIMIT
            ) {
              void createOpenAIMedia({
                kind: "speech",
                text: text.trim(),
                voice,
              });
            }
          }}
        >
          <label htmlFor={`${id}-speech`} className="block">
            Text to speak
          </label>
          <textarea
            id={`${id}-speech`}
            className={FIELD_CLASS}
            rows={3}
            aria-describedby={`${id}-speech-limit`}
            aria-invalid={speechLength > SPEECH_CHARACTER_LIMIT}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <p id={`${id}-speech-limit`}>
            {speechLength > SPEECH_CHARACTER_LIMIT
              ? "Shorten the text to 4,096 characters or fewer."
              : "Enter up to 4,096 characters."}
          </p>
          <label htmlFor={`${id}-voice`} className="block">
            Voice
          </label>
          <select
            id={`${id}-voice`}
            className={FIELD_CLASS}
            value={voice}
            onChange={(event) => setVoice(event.target.value)}
          >
            {VOICES.map((name) => (
              <option key={name} value={name} className="capitalize">
                {name}
              </option>
            ))}
          </select>
          <div>
            <Button
              type="submit"
              disabled={
                !canGenerate ||
                speechLength === 0 ||
                speechLength > SPEECH_CHARACTER_LIMIT
              }
            >
              {operation === "speech" ? "Creating speech…" : "Create speech"}
            </Button>
          </div>
        </form>
        {error?.operation === "speech" && <p role="alert">{error.message}</p>}
        {paths.speech && (
          <>
            <p>This speech uses an AI-generated voice.</p>
            <MediaPreview
              key={paths.speech}
              kind="speech"
              path={paths.speech}
            />
          </>
        )}
      </section>
    </div>
  );
}

function MediaPreview({
  kind,
  path,
}: {
  kind: "image" | "speech";
  path: string;
}) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const source = convertFileSrc(path);

  return (
    <div className="space-y-2">
      <p className="break-all select-text">Saved to {path}</p>
      {previewFailed ? (
        <p role="status">Preview unavailable. Open the saved file directly.</p>
      ) : kind === "image" ? (
        <img
          src={source}
          alt="Generated image"
          className="max-h-64 max-w-full object-contain"
          onError={() => setPreviewFailed(true)}
        />
      ) : (
        <audio
          src={source}
          controls
          preload="metadata"
          aria-label="AI-generated speech"
          className="w-full"
          onError={() => setPreviewFailed(true)}
        />
      )}
    </div>
  );
}
