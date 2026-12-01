import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLoginModalStore } from "@storyteller/ui-login-modal";
import { ArtcraftAccountBlock } from "./ArtcraftAccountBlock";

const account = vi.hoisted(() => ({
  getSession: vi.fn(),
  logout: vi.fn(),
  native: vi.fn(),
}));

vi.mock("@storyteller/api", () => ({
  UsersApi: class {
    GetSession = account.getSession;
    Logout = account.logout;
  },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: account.native }));

beforeEach(() => {
  useLoginModalStore.setState(useLoginModalStore.getInitialState(), true);
  account.getSession.mockResolvedValue({
    success: true,
    data: { loggedIn: true, user: { display_name: "Local test account" } },
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("opens the optional login only when requested from Accounts", async () => {
  account.getSession.mockResolvedValueOnce({
    success: true,
    data: { loggedIn: false },
  });
  const onLoginClick = vi.fn();
  const onLogout = vi.fn();
  render(
    <ArtcraftAccountBlock
      globalAccountLogoutCallback={onLogout}
      onLoginClick={onLoginClick}
    />,
  );
  const signIn = await screen.findByRole("button", { name: "Log In" });
  expect(useLoginModalStore.getState().isOpen).toBe(false);
  await userEvent.click(signIn);
  expect(onLoginClick).toHaveBeenCalledOnce();
  expect(useLoginModalStore.getState().isOpen).toBe(true);
  expect(onLogout).not.toHaveBeenCalled();
});

it("clears native credentials on logout even if offline and keeps sign-in closed", async () => {
  account.logout.mockRejectedValueOnce(new Error("Offline"));
  account.native.mockResolvedValueOnce({ status: "success" });
  const onLogout = vi.fn();
  const onLoginClick = vi.fn();
  render(
    <ArtcraftAccountBlock
      globalAccountLogoutCallback={onLogout}
      onLoginClick={onLoginClick}
    />,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Log Out" }));
  await screen.findByText("Not logged in");
  expect(account.native).toHaveBeenCalledExactlyOnceWith(
    "storyteller_purge_credentials_command",
  );
  expect(onLogout).toHaveBeenCalledOnce();
  expect(onLoginClick).not.toHaveBeenCalled();
  expect(useLoginModalStore.getState().isOpen).toBe(false);
});
