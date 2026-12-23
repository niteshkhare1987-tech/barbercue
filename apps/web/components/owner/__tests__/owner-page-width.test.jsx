import fs from "fs";
import path from "path";

// Owner pages must fill the workspace on laptops and monitors. The old rule matched the pages by CSS
// module file name (main[class*="dashboard-module"]), which only exists in development: production
// builds rename the classes, so the live site fell back to a narrow column with empty sides.
const root = path.join(__dirname, "../../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const block = (css, selector) => new RegExp(`(?:^|\\n)\\${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

test("the shell lets its pages use the full width at every screen size", () => {
  const css = read("components/owner/owner.module.css");
  expect(block(css, ".content")).toContain("--fq-page-max-width: none;");
  expect(block(css, ".content")).toContain("--fq-page-padding: 0;");
  expect(block(css, ".content")).not.toMatch(/(^|\s)max-width:/);
  expect(css).not.toMatch(/\[class[*^~]?=/);
});

test.each([
  ["components/dashboard/dashboard.module.css", ".page"],
  ["components/dashboard/dashboard.module.css", ".analyticsPage"],
  ["components/dashboard/dashboard.module.css", ".pageWide"],
  ["components/home/home.module.css", ".page"],
  ["components/connect/connect.module.css", ".page"],
])("%s %s takes its width from the shell, with its own width as the fallback", (file, selector) => {
  expect(block(read(file), selector)).toMatch(/max-width: var\(--fq-page-max-width, \d+px\)/);
});
