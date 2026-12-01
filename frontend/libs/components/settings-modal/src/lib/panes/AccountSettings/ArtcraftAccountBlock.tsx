import { useState, useEffect } from "react";
import { LoaderCircleIcon } from "lucide-react";
import { Button } from "@storyteller/ui-button";

import { UsersApi } from "@storyteller/api";
import { UserInfo } from "@storyteller/api";
import { useLoginModalStore } from "@storyteller/ui-login-modal";
import { invoke } from "@tauri-apps/api/core";

const usersApi = new UsersApi();

export interface ArtcraftAccountBlockProps {
  globalAccountLogoutCallback: () => void;
  onLoginClick: () => void;
}

export const ArtcraftAccountBlock = ({
  globalAccountLogoutCallback,
  onLoginClick,
}: ArtcraftAccountBlockProps) => {
  const [artcraftSession, setArtcraftSession] = useState<UserInfo | undefined>(
    undefined,
  );
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const [isCheckingArtcraftSession, setIsCheckingArtcraftSession] =
    useState(false);

  const [logoutError, setLogoutError] = useState(false);

  useEffect(() => {
    const fetchSession = async () => {
      setIsCheckingArtcraftSession(true);
      try {
        const result = await usersApi.GetSession();
        setArtcraftSession(result?.data?.user);
        setIsLoggedIn(result?.data?.loggedIn || false);
      } catch (e) {
        console.error("Error fetching Artcraft session", e);
        setArtcraftSession(undefined);
        setIsLoggedIn(false);
      } finally {
        setIsCheckingArtcraftSession(false);
      }
    };
    void fetchSession();
  }, []);

  const handleArtcraftButton = async () => {
    if (isCheckingArtcraftSession) return;
    if (!isLoggedIn) {
      onLoginClick();
      useLoginModalStore.getState().openModal();
      return;
    }

    setIsCheckingArtcraftSession(true);
    setLogoutError(false);
    useLoginModalStore.getState().invalidateSessionCheck();
    try {
      // Clear local credentials even if the account server is unavailable.
      await usersApi.Logout().catch(() => {});
      await invoke("storyteller_purge_credentials_command");
      setArtcraftSession(undefined);
      setIsLoggedIn(false);
      globalAccountLogoutCallback();
    } catch {
      setLogoutError(true);
    } finally {
      setIsCheckingArtcraftSession(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em]">
          ArtCraft account
        </p>
        <p className="truncate text-sm font-medium text-base-fg/80">
          {artcraftSession?.display_name || "Not logged in"}
        </p>
        {logoutError && (
          <p role="alert">
            Could not clear the saved session. Try logging out again.
          </p>
        )}
      </div>
      <Button
        variant={
          isCheckingArtcraftSession
            ? "secondary"
            : isLoggedIn
              ? "destructive"
              : "primary"
        }
        className="h-9 shrink-0 px-3"
        onClick={() => void handleArtcraftButton()}
        disabled={isCheckingArtcraftSession}
      >
        {isCheckingArtcraftSession ? (
          <LoaderCircleIcon className="animate-spin text-sm" />
        ) : isLoggedIn ? (
          "Log Out"
        ) : (
          "Log In"
        )}
      </Button>
    </div>
  );
};
