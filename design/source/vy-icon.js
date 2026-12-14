(function () {
  const toPascal = s => s.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
  const ns = 'http://www.w3.org/2000/svg';
  function build(name, size, sw) {
    const L = window.lucide;
    if (!L || !L.icons) return null;
    const node = L.icons[toPascal(name)];
    if (!node) return null;
    const children = Array.isArray(node[0]) ? node : (node[2] || []);
    const svg = document.createElementNS(ns, 'svg');
    const attrs = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const k in attrs) svg.setAttribute(k, attrs[k]);
    children.forEach(([tag, a]) => {
      const el = document.createElementNS(ns, tag);
      for (const k in a) if (k !== 'key') el.setAttribute(k, a[k]);
      svg.appendChild(el);
    });
    return svg;
  }
  const pending = new Set();
  class VyIcon extends HTMLElement {
    static get observedAttributes() { return ['name', 'size', 'stroke']; }
    connectedCallback() { this.render(); }
    attributeChangedCallback() { if (this.isConnected) this.render(); }
    render() {
      const size = this.getAttribute('size') || '20';
      this.style.display = 'inline-flex';
      this.style.flex = 'none';
      this.style.width = size + 'px';
      this.style.height = size + 'px';
      const svg = build(this.getAttribute('name') || '', size, this.getAttribute('stroke') || '1.5');
      if (!svg) { pending.add(this); return; }
      const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
      svg.style.display = 'block';
      root.replaceChildren(svg);
    }
  }
  if (!customElements.get('vy-icon')) customElements.define('vy-icon', VyIcon);
  function flush() { const a = [...pending]; pending.clear(); a.forEach(el => el.render()); }
  if (!window.lucide && !document.getElementById('vy-lucide')) {
    const s = document.createElement('script');
    s.id = 'vy-lucide';
    s.src = 'https://unpkg.com/lucide@0.468.0/dist/umd/lucide.min.js';
    s.onload = flush;
    document.head.appendChild(s);
  } else if (window.lucide) flush();
  else document.getElementById('vy-lucide').addEventListener('load', flush);
})();
