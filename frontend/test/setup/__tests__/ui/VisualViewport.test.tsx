// ソフトウェアキーボードによる表示領域の縮小と、通常表示への復帰を確認します。
import { act, cleanup, renderHook } from "@testing-library/react";
import { useVisualViewport } from "@/hooks/useVisualViewport";

const originalViewport = Object.getOwnPropertyDescriptor(
  window,
  "visualViewport",
);
const originalWidth = window.innerWidth;
const originalHeight = window.innerHeight;
let viewport: EventTarget & {
  height: number;
  offsetTop: number;
  scale: number;
};

beforeEach(() => {
  viewport = Object.assign(new EventTarget(), {
    height: 844,
    offsetTop: 0,
    scale: 1,
  });
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: viewport,
  });
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: 390,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: 844,
  });
});
afterEach(() => {
  cleanup();
  if (originalViewport)
    Object.defineProperty(window, "visualViewport", originalViewport);
  else Reflect.deleteProperty(window, "visualViewport");
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalWidth,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: originalHeight,
  });
  document.querySelector("input")?.remove();
});

it("reserves the visible keyboard area only while editing and restores navigation on close", () => {
  const { unmount } = renderHook(useVisualViewport);
  const input = document.createElement("input");
  document.body.append(input);
  act(() => {
    input.focus();
    viewport.height = 440;
    viewport.offsetTop = 20;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(document.documentElement).toHaveAttribute("data-keyboard-open");
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-height"),
  ).toBe("440px");
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-top"),
  ).toBe("20px");
  act(() => {
    viewport.height = 844;
    viewport.offsetTop = 0;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(document.documentElement).not.toHaveAttribute("data-keyboard-open");
  unmount();
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-height"),
  ).toBe("");
  act(() => {
    viewport.height = 400;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-height"),
  ).toBe("");
});

it("does not mistake resizing or pinch zoom for keyboard input", () => {
  renderHook(useVisualViewport);
  act(() => {
    viewport.height = 500;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(document.documentElement).not.toHaveAttribute("data-keyboard-open");
  act(() => {
    viewport.scale = 2;
    viewport.height = 300;
    viewport.dispatchEvent(new Event("resize"));
  });
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-height"),
  ).toBe("500px");
});

it("falls back to CSS viewport units when VisualViewport is unavailable", () => {
  Reflect.deleteProperty(window, "visualViewport");
  expect(window.visualViewport).toBeUndefined();
  renderHook(useVisualViewport);
  expect(
    document.documentElement.style.getPropertyValue("--visual-viewport-height"),
  ).toBe("");
});
