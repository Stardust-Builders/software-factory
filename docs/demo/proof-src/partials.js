// Shared sidebar markup, injected into both pages so the shell is identical.
const ic = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const items = [
  ["Home", '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'],
  ["Topics", '<path d="M4 6h16M4 12h16M4 18h10"/>'],
  ["Skills", '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6L3.3 9.3l6.1-.7z"/>'],
  ["Activity", '<path d="M3 12h4l3-8 4 16 3-8h4"/>'],
  ["Agents", '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 7V4M9 13h.01M15 13h.01"/>'],
  ["Settings", '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'],
];
document.querySelector(".side").innerHTML =
  `<div class="logo"><i></i>Spaces</div><nav class="side-nav">${items.map(([n, d]) => `<div class="side-item${n === "Agents" ? " on" : ""}">${ic(d)}${n}</div>`).join("")}</nav>` +
  `<div class="side-foot"><div class="side-user"><div class="avatar">M</div><div><b>Michael</b><small>Personal space</small></div></div></div>`;
