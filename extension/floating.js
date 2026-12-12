// Small ReturnZero button in the bottom-left corner of web pages (optional, see the extension options).
(() => {
  if (window.top !== window || document.getElementById("returnzero-floating-host")) return;
  const host = document.createElement("div");
  host.id = "returnzero-floating-host";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; left: 16px; bottom: 16px; z-index: 2147483646; display: flex; align-items: center; gap: 6px;
              font: 500 12px/1.2 system-ui, sans-serif; }
      button.m { width: 52px; height: 52px; border: 0; padding: 0; border-radius: 50%; cursor: pointer; background: transparent;
                 filter: drop-shadow(0 6px 14px rgba(12,33,49,.35)); transition: transform .2s cubic-bezier(.2,.9,.3,1.4); }
      button.m:hover { transform: translateY(-3px) scale(1.06); }
      button.m:focus-visible { outline: 3px solid #16b8c5; outline-offset: 2px; }
      img { width: 100%; height: 100%; animation: bob 3.2s ease-in-out infinite; }
      @keyframes bob { 50% { transform: translateY(-3px); } }
      @media (prefers-reduced-motion: reduce) { img { animation: none; } }
      .tip { opacity: 0; transform: translateX(-4px); transition: .18s; background: #173447; color: #fff; padding: 6px 10px; border-radius: 999px; pointer-events: none; }
      .wrap:hover .tip { opacity: 1; transform: none; }
      button.x { position: absolute; left: 38px; top: -4px; width: 18px; height: 18px; border-radius: 50%; border: 0; background: #fff;
                 color: #173447; font-size: 12px; line-height: 18px; cursor: pointer; opacity: 0; box-shadow: 0 1px 4px rgba(0,0,0,.25); }
      .wrap:hover button.x { opacity: 1; }
    </style>
    <div class="wrap">
      <button class="m" aria-label="Open ReturnZero, your KLX learning companion"><img alt="" src="${chrome.runtime.getURL("mascot.svg")}"></button>
      <button class="x" aria-label="Hide ReturnZero on this page" title="Hide on this page">×</button>
      <span class="tip">Ask ReturnZero</span>
    </div>`;
  root.querySelector("button.m").addEventListener("click", () => chrome.runtime.sendMessage({ type: "open-panel" }));
  root.querySelector("button.x").addEventListener("click", () => host.remove());
  document.documentElement.appendChild(host);
})();
