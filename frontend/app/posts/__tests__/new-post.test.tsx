import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

const push = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({
  createPost: vi.fn(),
  deletePost: vi.fn(),
  submitPost: vi.fn(),
  getSocieties: vi.fn(),
}));
vi.mock("@/lib/api/posts", () => api);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("@/components/ui/map-picker", () => ({ MapPicker: () => null }));
vi.mock("@/components/ui/india-location-picker", () => ({
  IndiaLocationPicker: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange("Pune, Maharashtra")}>Pick Pune</button>
  ),
}));

import NewPostPage from "@/app/posts/new/page";

const ME = { id: "me", name: "Asha Rao", roles: [], verification_level: 1 } as unknown as UserInfo;

beforeEach(() => {
  vi.clearAllMocks();
  api.submitPost.mockResolvedValue({});
  api.deletePost.mockResolvedValue(undefined);
  useAuthStore.getState().clearSession();
  useAuthStore.getState().setSession("t", ME);
});

async function askForSomeoneElse() {
  render(<NewPostPage />);
  fireEvent.click(await screen.findByLabelText("Someone else"));
  fireEvent.click(screen.getByRole("checkbox", { name: /They know I'm asking/ }));
  fireEvent.change(screen.getByLabelText(/Society or locality/), { target: { value: "Palm Grove Heights" } });
  fireEvent.submit(document.querySelector("form")!);
}

describe("Asking while the server is being updated", () => {
  it("shows neither new choice on a server without them", async () => {
    api.getSocieties.mockRejectedValue(new Error("Not Found"));
    render(<NewPostPage />);
    await waitFor(() => expect(api.getSocieties).toHaveBeenCalled());
    expect(screen.queryByText("Who is it for?")).toBeNull();
    expect(screen.queryByLabelText(/Society or locality/)).toBeNull();
  });

  it("sends a request whose choices were kept", async () => {
    api.getSocieties.mockResolvedValue({ items: [] });
    api.createPost.mockResolvedValue({ id: "p1", society: "Palm Grove Heights", for_someone_else: true });
    await askForSomeoneElse();
    await waitFor(() => expect(api.submitPost).toHaveBeenCalledWith("t", "p1"));
    expect(api.deletePost).not.toHaveBeenCalled();
  });

  it("never sends one whose choices were dropped, and says so", async () => {
    api.getSocieties.mockResolvedValue({ items: [] });
    api.createPost.mockResolvedValue({ id: "p1" });
    await askForSomeoneElse();
    expect(await screen.findByText(/your request wasn't sent/)).toBeTruthy();
    expect(api.deletePost).toHaveBeenCalledWith("t", "p1");
    expect(api.submitPost).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Asking without an invite code", () => {
  it("says the HealAll team checks it and that it's one request at a time", async () => {
    api.getSocieties.mockResolvedValue({ societies: [] });
    useAuthStore.getState().setSession("t", { ...ME, needs_invite: true });
    render(<NewPostPage />);
    expect(await screen.findByText(/once the healall team approves it/i)).toBeTruthy();
    expect(screen.getByText(/one request at a time/i)).toBeTruthy();
  });
});
