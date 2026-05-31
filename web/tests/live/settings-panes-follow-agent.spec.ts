// Settings round-trip for the sandbox "New panes follow the agent" toggle.
//
// Drives the toggle through the real dashboard UI on /settings/sandbox and
// asserts the live `aoe serve` backend persisted panes_follow_agent=true to
// the profile settings (PATCH /api/settings). Covers the web half of the
// panes_follow_agent feature.

import { test, expect } from "../helpers/liveTest";

test("panes_follow_agent toggle persists through the dashboard", async ({
  serve,
  page,
}) => {
  await page.goto(`${serve.baseUrl}/settings/sandbox`);

  // ToggleField renders the label text in a sibling <div>, not a <label>,
  // so the switch button's accessible name does not include the label.
  // Locate the label text and walk up to the wrapper, then grab the switch.
  const toggle = page
    .getByText("New panes follow the agent")
    .locator(
      'xpath=ancestor::div[contains(@class, "flex") and contains(@class, "items-center") and contains(@class, "justify-between")][1]',
    )
    .locator('button[role="switch"]');
  await expect(toggle).toBeVisible({ timeout: 10_000 });

  const wasChecked = (await toggle.getAttribute("aria-checked")) === "true";
  await toggle.click();
  const expected = !wasChecked;

  await expect(async () => {
    const after = await fetch(`${serve.baseUrl}/api/settings`).then((r) =>
      r.json(),
    );
    expect(Boolean(after?.sandbox?.panes_follow_agent)).toBe(expected);
  }).toPass({ timeout: 5_000 });
});
