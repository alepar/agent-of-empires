// Settings round-trip for the sandbox "New panes follow the agent" toggle.
//
// Drives the toggle through the real dashboard UI on /settings/sandbox and
// asserts the live `aoe serve` backend persisted panes_follow_agent to the
// profile config. The dashboard saves via PATCH /api/profiles/{profile}/settings
// (the per-profile overlay), so the readback must use the same profile
// endpoint, not the global GET /api/settings. Mirrors settings-advanced-fold.spec.ts.

import { test, expect } from "../helpers/liveTest";

test("panes_follow_agent toggle persists through the dashboard", async ({
  serve,
  page,
}) => {
  const profiles: Array<{ name: string; is_default?: boolean }> = await fetch(
    `${serve.baseUrl}/api/profiles`,
  ).then((r) => r.json());
  const defaultProfile =
    profiles.find((p) => p.is_default)?.name ?? profiles[0]?.name ?? "main";
  const profileUrl = `${serve.baseUrl}/api/profiles/${encodeURIComponent(defaultProfile)}/settings`;

  const before = await fetch(profileUrl).then((r) => r.json());
  const baseline = Boolean(before?.sandbox?.panes_follow_agent);
  const expected = !baseline;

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

  await toggle.click();

  await expect(async () => {
    const after = await fetch(profileUrl).then((r) => r.json());
    expect(Boolean(after?.sandbox?.panes_follow_agent)).toBe(expected);
  }).toPass({ timeout: 5_000 });
});
