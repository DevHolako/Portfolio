// Checks every text/background pair in both themes against WCAG AA.
const lum = (hex: string) => {
  const c = hex.replace("#", "").match(/../g)!.map((h) => parseInt(h, 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const themes = {
  light: { bg: "#f4f1ea", surface: "#faf8f3", text: "#1b1a17", muted: "#57534a", accent: "#8a4300", "accent-hover": "#5c2c00", focus: "#1d4ed8", dash: "#8a867b" },
  dark: { bg: "#0f0e0c", surface: "#161512", text: "#e6e1d6", muted: "#a39d90", accent: "#f2b04c", "accent-hover": "#ffd38a", focus: "#8ab4ff", dash: "#7a756b" },
};
let fail = 0;
for (const [name, t] of Object.entries(themes)) {
  for (const bg of ["bg", "surface"] as const) {
    for (const fg of ["text", "muted", "accent", "accent-hover"] as const) {
      const r = ratio(t[fg], t[bg]); if (r < 4.5) fail++;
      console.log(`${name.padEnd(5)} ${fg.padEnd(12)} on ${bg.padEnd(7)} ${r.toFixed(2)} ${r >= 4.5 ? "ok" : "FAIL"}`);
    }
    for (const fg of ["focus", "dash"] as const) { const r = ratio(t[fg], t[bg]); if (r < 3) fail++; console.log(`${name.padEnd(5)} ${fg.padEnd(12)} on ${bg.padEnd(7)} ${r.toFixed(2)} ${r >= 3 ? "ok (3:1 UI)" : "FAIL (3:1 UI)"}`); }
  }
}
process.exit(fail ? 1 : 0);
