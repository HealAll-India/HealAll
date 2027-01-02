import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BotCheck, SLOW_MS } from "../bot-check";

type Options = Record<string, (arg?: string) => unknown> & { sitekey: string };

const STUCK = /didn't load/;
const again = () => fireEvent.click(screen.getByRole("button", { name: "try the check again" }));

function fakeTurnstile() {
  let made = 0;
  const turnstile = {
    render: vi.fn((_el: HTMLElement, _options: Record<string, unknown>) => `w${++made}`),
    remove: vi.fn(),
  };
  window.turnstile = turnstile;
  return { turnstile, options: () => turnstile.render.mock.lastCall![1] as Options };
}

describe("BotCheck", () => {
  afterEach(() => {
    vi.useRealTimers();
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

  it("says so when Cloudflare's script is blocked, and asks for it again on a retry", async () => {
    const onToken = vi.fn();
    render(<BotCheck siteKey="site" onToken={onToken} />);
    const script = document.getElementById("cf-turnstile")!;
    await act(async () => void script.dispatchEvent(new Event("error")));
    expect(screen.getByRole("status")).toHaveTextContent(STUCK);

    again();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    const second = document.getElementById("cf-turnstile")!;
    expect(second).not.toBe(script);
    const { options } = fakeTurnstile();
    await act(async () => void second.dispatchEvent(new Event("load")));
    act(() => void options().callback("tok"));
    expect(onToken).toHaveBeenLastCalledWith("tok");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("replaces a script that never arrives", async () => {
    vi.useFakeTimers();
    render(<BotCheck siteKey="site" onToken={vi.fn()} />);
    const script = document.getElementById("cf-turnstile")!;
    await act(async () => void vi.advanceTimersByTime(SLOW_MS));
    expect(screen.getByRole("status")).toHaveTextContent(STUCK);
    again();
    expect(document.getElementById("cf-turnstile")).not.toBe(script);
  });

  it("says so after a fair wait, and takes it back if the check passes late", async () => {
    vi.useFakeTimers();
    const { options } = fakeTurnstile();
    const onToken = vi.fn();
    render(<BotCheck siteKey="site" onToken={onToken} />);
    await act(async () => void vi.advanceTimersByTime(SLOW_MS - 1));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByRole("status")).toHaveTextContent(STUCK);
    act(() => void options().callback("late"));
    expect(onToken).toHaveBeenLastCalledWith("late");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("starts a fresh check on a retry after Cloudflare reports an error", async () => {
    const { turnstile, options } = fakeTurnstile();
    const onToken = vi.fn();
    render(<BotCheck siteKey="site" onToken={onToken} />);
    await act(async () => {});
    act(() => void options()["error-callback"]("300030"));
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("status")).toHaveTextContent(STUCK);
    again();
    await act(async () => {});
    expect(turnstile.remove).toHaveBeenCalledWith("w1");
    expect(turnstile.render).toHaveBeenCalledTimes(2);
  });

  it("asks for the tick when that is what it waits for, in case the box is blank", async () => {
    vi.useFakeTimers();
    const { turnstile, options } = fakeTurnstile();
    render(<BotCheck siteKey="site" onToken={vi.fn()} />);
    await act(async () => {});
    act(() => void options()["before-interactive-callback"]());
    act(() => void vi.advanceTimersByTime(SLOW_MS - 1));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.getByRole("status")).toHaveTextContent(/Tick the box above.*No box there\?/);
    again();
    await act(async () => {});
    expect(turnstile.render).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("stays quiet once it has passed", async () => {
    vi.useFakeTimers();
    const { options } = fakeTurnstile();
    render(<BotCheck siteKey="site" onToken={vi.fn()} />);
    await act(async () => {});
    act(() => void options()["before-interactive-callback"]());
    act(() => void options().callback("tok"));
    act(() => void options()["after-interactive-callback"]());
    act(() => void vi.advanceTimersByTime(SLOW_MS * 4));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
