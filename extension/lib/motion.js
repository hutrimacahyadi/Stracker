// Motion ringan, diadaptasi dari pola motion-primitives (AnimatedBackground, AnimatedGroup) tanpa React.
// Hanya menambah kelas/variabel CSS; tidak menyentuh data atau logika app.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const filled = new WeakMap();   // daftar -> sudah berisi?
const sizes = new ResizeObserver(() => queue());

function segment(seg) {
  const on = seg.querySelector(':scope > button.active');
  if (!on || !on.offsetWidth) return;        // tab tersembunyi: ResizeObserver memanggil lagi
  const x = `${on.offsetLeft}px`, w = `${on.offsetWidth}px`;
  if (seg.style.getPropertyValue('--x') !== x) seg.style.setProperty('--x', x);
  if (seg.style.getPropertyValue('--w') !== w) seg.style.setProperty('--w', w);
  if (!seg.classList.contains('mo-seg')) { seg.classList.add('mo-seg'); sizes.observe(seg); }
}

// Masuk berurutan hanya saat daftar berubah dari kosong ke berisi, bukan tiap refresh live.
function list(el) {
  const has = [...el.children].some((c) => !c.classList.contains('muted'));
  if (has && !filled.get(el) && !still.matches) {
    el.classList.add('mo-in');
    setTimeout(() => el.classList.remove('mo-in'), 500);
  }
  filled.set(el, has);
}

let pending = false;
function queue() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    document.querySelectorAll('.mk-seg').forEach(segment);
    document.querySelectorAll('.list, .mk-list').forEach(list);
  });
}

new MutationObserver(queue).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
queue();
