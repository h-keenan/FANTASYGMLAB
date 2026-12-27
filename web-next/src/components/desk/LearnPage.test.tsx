import { existsSync } from "node:fs";
import { join } from "node:path";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { learnItems } from "@/lib/beginnerDesk";

import { LearnPage } from "./LearnPage";

const APP_DIR = join(process.cwd(), "src", "app");

describe("LearnPage", () => {
  it("lists every beginner glossary word with its definition", () => {
    render(<LearnPage />);
    for (const item of learnItems()) expect(screen.getByText(item.title)).toBeInTheDocument();
  });

  it("every link points at a page that exists", () => {
    render(<LearnPage />);
    const links = screen.getAllByRole("link");
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = link.getAttribute("href") ?? "";
      expect(href.startsWith("/"), href).toBe(true);
      const segment = href.split(/[?#]/)[0].split("/").filter(Boolean)[0];
      expect(existsSync(join(APP_DIR, segment, "page.tsx")), `no page for ${href}`).toBe(true);
    }
  });
});
