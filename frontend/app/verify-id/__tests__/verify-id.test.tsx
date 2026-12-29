import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import type { IdentityStatus } from "@/lib/api/identity";
import { CONSENT_VERSION } from "@/lib/identity/consent";
import { useAuthStore } from "@/lib/stores/auth-store";
import type { UserInfo } from "@/lib/types/api";

const api = vi.hoisted(() => ({
  getIdentityStatus: vi.fn(),
  verifyAadhaarQr: vi.fn(),
  submitOtherId: vi.fn(),
  withdrawIdentity: vi.fn(),
}));
vi.mock("@/lib/api/identity", async (original) => ({ ...(await original<object>()), ...api }));
const readAadhaarFile = vi.hoisted(() => vi.fn());
const findAadhaarQr = vi.hoisted(() => vi.fn());
vi.mock("@/lib/identity/aadhaar-qr", () => ({ readAadhaarFile, findAadhaarQr }));
const fileToCanvases = vi.hoisted(() => vi.fn());
vi.mock("@/lib/identity/read-file", async (original) => ({ ...(await original<object>()), fileToCanvases }));
vi.mock("@/lib/identity/cover", () => ({ drawCovered: vi.fn(), coveredJpeg: () => "BASE64" }));

import VerifyIdPage from "@/app/verify-id/page";
import { PasswordNeeded } from "@/lib/identity/read-file";

const STATUS: IdentityStatus = {
  enabled: true,
  aadhaar_available: true,
  consent_version: CONSENT_VERSION,
  verification_level: 1,
  check: null,
};
const APPROVED = {
  id_type: "aadhaar",
  status: "approved",
  last4: "1234",
  reject_reason: null,
  consented_at: "2026-12-27T10:00:00Z",
  decided_at: "2026-12-27T10:00:00Z",
} as const;
const FILE = new File(["x"], "aadhaar.jpg", { type: "image/jpeg" });

function show(status: Partial<IdentityStatus> | null) {
  api.getIdentityStatus.mockResolvedValue(status && { ...STATUS, ...status });
  return render(<VerifyIdPage />);
}
const pick = (view: ReturnType<typeof render>) =>
  fireEvent.change(view.container.querySelector("input[type=file]") as HTMLInputElement, { target: { files: [FILE] } });

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().setSession("t", { id: "me", name: "Asha Rao", roles: [], verification_level: 1 } as unknown as UserInfo);
});

describe("VerifyIdPage", () => {
  it.each([null, { enabled: false }])("offers nothing while ID checks are off (%o)", async (status) => {
    const view = show(status);
    expect(await screen.findByText("ID checks aren't open yet")).toBeInTheDocument();
    expect(view.container.querySelector("input")).toBeNull();
  });

  it("offers both ways with neither chosen, and only other IDs without UIDAI's certificates", async () => {
    const view = show({});
    const radios = await screen.findAllByRole("radio");
    expect(radios).toHaveLength(2);
    radios.forEach((r) => expect(r).not.toBeChecked());
    view.unmount();
    show({ aadhaar_available: false });
    expect(await screen.findAllByRole("radio")).toHaveLength(1);
  });

  it("reads nothing before the member agrees, then sends only the QR's digits", async () => {
    readAadhaarFile.mockResolvedValue({ kind: "secure", digits: "777" });
    api.verifyAadhaarQr.mockResolvedValue(APPROVED);
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Aadhaar/ }));
    expect(view.container.querySelector("input[type=file]")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    pick(view);
    expect(await screen.findByText("Your ID is verified")).toBeInTheDocument();
    expect(api.verifyAadhaarQr).toHaveBeenCalledWith("t", "777");
    expect(useAuthStore.getState().user?.verification_level).toBe(2);
  });

  it("sends nothing for the older QR code", async () => {
    readAadhaarFile.mockResolvedValue({ kind: "old" });
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Aadhaar/ }));
    fireEvent.click(screen.getByRole("checkbox"));
    pick(view);
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing was sent");
    expect(api.verifyAadhaarQr).not.toHaveBeenCalled();
  });

  it("asks for a PDF's password and uses it on this device only", async () => {
    readAadhaarFile.mockRejectedValueOnce(new PasswordNeeded(false)).mockResolvedValue({ kind: "none" });
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Aadhaar/ }));
    fireEvent.click(screen.getByRole("checkbox"));
    pick(view);
    fireEvent.change(await screen.findByLabelText("This PDF has a password"), { target: { value: "ASHA1990" } });
    fireEvent.click(screen.getByRole("button", { name: "Open the PDF" }));
    await waitFor(() => expect(readAadhaarFile).toHaveBeenLastCalledWith(FILE, "ASHA1990"));
    expect(api.verifyAadhaarQr).not.toHaveBeenCalled();
  });

  it("refuses an Aadhaar in the other-ID box", async () => {
    fileToCanvases.mockResolvedValue([document.createElement("canvas")]);
    findAadhaarQr.mockResolvedValue({ kind: "secure", digits: "1" });
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Another ID/ }));
    pick(view);
    expect(await screen.findByRole("alert")).toHaveTextContent("That's an Aadhaar");
    expect(screen.queryByRole("button", { name: "Send for checking" })).toBeNull();
  });

  it("sends another ID only once it is covered and agreed", async () => {
    fileToCanvases.mockResolvedValue([document.createElement("canvas")]);
    findAadhaarQr.mockResolvedValue({ kind: "none" });
    api.submitOtherId.mockResolvedValue({ ...APPROVED, id_type: "pan", status: "pending", last4: null, decided_at: null });
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Another ID/ }));
    fireEvent.change(screen.getByLabelText("Which ID?"), { target: { value: "pan" } });
    pick(view);
    const send = await screen.findByRole("button", { name: "Send for checking" });
    const [covered, agreed] = screen.getAllByRole("checkbox");
    fireEvent.click(covered);
    expect(send).toBeDisabled();
    fireEvent.click(agreed);
    fireEvent.click(send);
    expect(await screen.findByText("Waiting for an admin")).toBeInTheDocument();
    expect(api.submitOtherId).toHaveBeenCalledWith("t", "pan", "BASE64");
  });

  it("lets a verified member remove their check while the feature is off", async () => {
    api.withdrawIdentity.mockResolvedValue({ deleted_at: "" });
    show({ enabled: false, verification_level: 2, check: APPROVED });
    fireEvent.click(await screen.findByRole("button", { name: "Remove my ID check" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove it" }));
    expect(await screen.findByText(/Your ID check is deleted/)).toBeInTheDocument();
    expect(useAuthStore.getState().user?.verification_level).toBe(1);
  });

  it("explains a rejection and offers both ways again", async () => {
    show({ check: { ...APPROVED, id_type: "pan", status: "rejected", last4: null, reject_reason: "number_visible" } });
    expect(await screen.findByText(/number could still be read/)).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("shows the API's own words when a check fails", async () => {
    readAadhaarFile.mockResolvedValue({ kind: "secure", digits: "777" });
    api.verifyAadhaarQr.mockRejectedValue(new ApiError("The name on this ID doesn't match", 422));
    const view = show({});
    fireEvent.click(await screen.findByRole("radio", { name: /^Aadhaar/ }));
    fireEvent.click(screen.getByRole("checkbox"));
    pick(view);
    expect(await screen.findByRole("alert")).toHaveTextContent("The name on this ID doesn't match");
  });
});
