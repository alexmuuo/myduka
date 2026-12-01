import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// The app uses the automatic JSX runtime; make React available to any file
// that the test transform compiles with the classic one.
globalThis.React = React;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// jsdom has no matchMedia; the theme code asks for it.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  });
}
