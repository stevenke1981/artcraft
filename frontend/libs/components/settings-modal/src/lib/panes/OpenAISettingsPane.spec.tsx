import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpenAISettingsPane } from "./OpenAISettingsPane";
import { useOpenAISettingsStore } from "./openai-settings-store";

const ipc = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: ipc.invoke,
  convertFileSrc: (path: string) => `http://asset.localhost${path}`,
}));

beforeEach(() => {
  useOpenAISettingsStore.setState(
    useOpenAISettingsStore.getInitialState(),
    true,
  );
});

afterEach(() => {
  cleanup();
  ipc.invoke.mockReset();
});

it("saves and replaces a masked key explicitly, then removes it", async () => {
  const user = userEvent.setup();
  ipc.invoke
    .mockResolvedValueOnce(false)
    .mockResolvedValue({ status: "success" });
  render(<OpenAISettingsPane />);

  await screen.findByText("No API key saved.");
  const key = screen.getByLabelText<HTMLInputElement>("OpenAI API key");
  expect(key.type).toBe("password");
  await user.type(key, "  test-key  ");
  expect(ipc.invoke.mock.calls).toEqual([["has_openai_api_key_command"]]);
  await user.click(screen.getByRole("button", { name: "Save key" }));
  await screen.findByText("API key saved.");
  expect(key.value).toBe("");
  expect(ipc.invoke).toHaveBeenLastCalledWith("provider_set_api_key_command", {
    request: { provider_credential: "openai_api_key", api_key: "test-key" },
  });

  await user.type(key, "replacement");
  await user.click(screen.getByRole("button", { name: "Replace key" }));
  await screen.findByText("API key saved.");
  expect(ipc.invoke).toHaveBeenLastCalledWith("provider_set_api_key_command", {
    request: { provider_credential: "openai_api_key", api_key: "replacement" },
  });

  await user.click(screen.getByRole("button", { name: "Remove key" }));
  await screen.findByText("API key removed.");
  expect(ipc.invoke).toHaveBeenLastCalledWith("provider_clear_command", {
    request: { provider_credential: "openai_api_key" },
  });
  expect(screen.queryByRole("button", { name: "Remove key" })).toBeNull();
});

it("keeps generation busy and delivers its preview after leaving Settings", async () => {
  const user = userEvent.setup();
  let finishImage!: (path: string) => void;
  const image = new Promise<string>((resolve) => {
    finishImage = resolve;
  });
  ipc.invoke.mockResolvedValueOnce(true).mockReturnValueOnce(image);
  const { unmount } = render(<OpenAISettingsPane />);

  await screen.findByText("A key is configured.");
  expect(screen.getByLabelText<HTMLInputElement>("OpenAI API key").value).toBe(
    "",
  );
  await user.type(screen.getByLabelText("Image description"), "A paper boat");
  await user.click(screen.getByRole("button", { name: "Create image" }));
  expect(ipc.invoke).toHaveBeenLastCalledWith("generate_openai_media_command", {
    request: { kind: "image", prompt: "A paper boat" },
  });
  unmount();
  render(<OpenAISettingsPane />);
  await user.type(screen.getByLabelText("Text to speak"), "Hello");
  const createSpeech = screen.getByRole<HTMLButtonElement>("button", {
    name: "Create speech",
  });
  expect(createSpeech.disabled).toBe(true);
  expect(screen.getByRole("status").textContent).toContain("Creating an image");
  expect(ipc.invoke).toHaveBeenCalledTimes(2);

  await act(async () => finishImage("/downloads/paper-boat.png"));
  const preview = await screen.findByRole("img", { name: "Generated image" });
  expect(preview.getAttribute("src")).toBe(
    "http://asset.localhost/downloads/paper-boat.png",
  );
  expect(screen.getByText("Saved to /downloads/paper-boat.png")).toBeTruthy();
  expect(createSpeech.disabled).toBe(false);
});

it("validates speech input and supports retrying with the selected voice", async () => {
  const user = userEvent.setup();
  ipc.invoke
    .mockResolvedValueOnce(true)
    .mockRejectedValueOnce("OpenAI reported a rate or quota limit.")
    .mockResolvedValueOnce("/downloads/speech.mp3");
  render(<OpenAISettingsPane />);
  await screen.findByText("A key is configured.");

  const input = screen.getByLabelText("Text to speak");
  const button = screen.getByRole<HTMLButtonElement>("button", {
    name: "Create speech",
  });
  fireEvent.change(input, { target: { value: "𠮷".repeat(4097) } });
  expect(button.disabled).toBe(true);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(ipc.invoke).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: " Hello, world! " } });
  await user.selectOptions(screen.getByLabelText("Voice"), "marin");
  await user.click(button);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "rate or quota limit",
  );
  expect(ipc.invoke).toHaveBeenLastCalledWith("generate_openai_media_command", {
    request: { kind: "speech", text: "Hello, world!", voice: "marin" },
  });

  await user.click(button);
  await screen.findByText("Saved to /downloads/speech.mp3");
  const audio = screen.getByLabelText<HTMLAudioElement>("AI-generated speech");
  expect(audio.controls).toBe(true);
  expect(audio.getAttribute("src")).toBe(
    "http://asset.localhost/downloads/speech.mp3",
  );
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
