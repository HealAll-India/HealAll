import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BotCheck } from "../bot-check";

type Options = Record<string, (arg?: string) => unknown> & { sitekey: string };

describe("BotCheck", () => {
  afterEach(() => {
    delete window.turnstile;
    document.getElementById("cf-turnstile")?.remove();
  });

  it("passes on the token, drops it when it expires, and cleans up", async () => {
    const turnstile = { render: vi.fn((_el: HTMLElement, _options: Record<string, unknown>) => "w1"), remove: vi.fn() };
    window.turnstile = turnstile;
    const onToken = vi.fn();
    const { unmount } = render(<BotCheck siteKey="site" onToken={onToken} />);
    await act(async () => {});
    const options = turnstile.render.mock.calls[0][1] as Options;
    expect(options.sitekey).toBe("site");
    act(() => void options.callback("tok"));
    expect(onToken).toHaveBeenLastCalledWith("tok");
    act(() => void options["expired-callback"]());
    expect(onToken).toHaveBeenLastCalledWith(null);
    unmount();
    expect(turnstile.remove).toHaveBeenCalledWith("w1");
  });

  it("says so when Cloudflare's script can't load", async () => {
    render(<BotCheck siteKey="site" onToken={vi.fn()} />);
    const script = document.getElementById("cf-turnstile")!;
    await act(async () => void script.dispatchEvent(new Event("error")));
    expect(screen.getByRole("status")).toHaveTextContent("couldn't load the check");
  });
});
