import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({ getIdentityQueue: vi.fn(), decideIdentity: vi.fn(), openIdentityPicture: vi.fn() }));
vi.mock("@/lib/api/identity", async (original) => ({ ...(await original<object>()), ...api }));

import IdentityAdminPage from "@/app/admin/identity/page";

const ITEM = {
  check_id: "c1",
  member_id: "u1",
  member_name: "Meera Iyer",
  id_type: "voter_id",
  submitted_at: new Date().toISOString(),
};

function signIn(roles: string[]) {
  useAuthStore.getState().setSession("t", { id: "me", name: "Arjun", roles } as UserInfo);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("createImageBitmap", async () => ({ width: 10, height: 10 }));
  api.getIdentityQueue.mockResolvedValue({ items: [ITEM], total: 1 });
  api.openIdentityPicture.mockResolvedValue(new Blob());
  api.decideIdentity.mockResolvedValue(undefined);
});

describe("IdentityAdminPage", () => {
  it.each(["moderator", "case_verifier"])("is closed to a %s", (role) => {
    signIn([role]);
    render(<IdentityAdminPage />);
    expect(screen.getByText("For admins only")).toBeInTheDocument();
    expect(api.getIdentityQueue).not.toHaveBeenCalled();
  });

  it("opens the picture only when asked, and verifies only after that", async () => {
    signIn(["admin"]);
    render(<IdentityAdminPage />);
    const verify = await screen.findByRole("button", { name: "Verify" });
    expect(verify).toBeDisabled();
    expect(api.openIdentityPicture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open the picture" }));
    expect(await screen.findByRole("img", { name: "Voter ID sent by Meera Iyer" })).toBeInTheDocument();
    fireEvent.click(verify);
    await waitFor(() => expect(api.decideIdentity).toHaveBeenCalledWith("t", "c1", null));
    expect(await screen.findByText(/verified. The picture is deleted/)).toBeInTheDocument();
  });

  it("needs a reason to reject", async () => {
    signIn(["head_admin"]);
    render(<IdentityAdminPage />);
    const reject = await screen.findByRole("button", { name: "Reject" });
    expect(reject).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason, if you reject it"), { target: { value: "number_visible" } });
    fireEvent.click(reject);
    await waitFor(() => expect(api.decideIdentity).toHaveBeenCalledWith("t", "c1", "number_visible"));
  });
});
