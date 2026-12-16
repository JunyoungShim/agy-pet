const STATE_LABELS = {
  needs_input: '확인이 필요해요!',
  error: '오류가 발생했어요',
  working: {
    coding: '코드 작성 중...',
    terminal: '명령 실행 중...',
    reading: '파일 탐색 중...',
    thinking: '생각 중...',
  },
  success: '완료! 리뷰 대기',
  idle: '대기 중',
  sleeping: 'Zzz...',
};

let currentSnap = null;
let frameTimer = null;
let frameIndex = 0;
let lastDrawW = 64;
let lastDrawH = 64;

const stageEl = document.getElementById('stage');
const bubbleEl = document.getElementById('bubble');
const badgeEl = document.getElementById('badge');
const bubbleTextEl = document.getElementById('bubble-text');
const petWrapEl = document.getElementById('pet-wrap');
const spriteEl = document.getElementById('sprite');
const menuEl = document.getElementById('context-menu');
const menuPetsEl = document.getElementById('menu-pets');
const btnBubble = document.getElementById('btn-bubble');
const btnTopmost = document.getElementById('btn-topmost');
const btnHide = document.getElementById('btn-hide');

function goApi() {
  return window.go?.main?.App;
}

function formatBubbleText(eff) {
  const st = eff?.state || 'idle';
  let text = '대기 중';
  if (st === 'working') {
    text = STATE_LABELS.working[eff?.detail] || STATE_LABELS.working.thinking;
  } else {
    text = STATE_LABELS[st] || '대기 중';
  }
  if ((eff?.activeCount || 0) > 1) {
    text += ` (${eff.activeCount})`;
  }
  return text;
}

function syncWindowBounds(menuOpen = !menuEl.classList.contains('hidden')) {
  const bubbleVisible = !bubbleEl.classList.contains('hidden');
  let w = lastDrawW + 8;
  let h = lastDrawH + 8;
  if (bubbleVisible) {
    w = Math.max(lastDrawW + 16, 176);
    h = lastDrawH + 42;
  }
  if (menuOpen) {
    w = Math.max(w, 196);
    h = Math.max(h, 224);
  }
  goApi()?.ResizeAnchored(Math.round(w), Math.round(h));
}

function stopAnimation() {
  if (frameTimer) {
    clearInterval(frameTimer);
    frameTimer = null;
  }
}

function renderPet(snap) {
  currentSnap = snap;
  const eff = snap.effective || { state: 'idle', detail: '' };
  const cfg = snap.config || { scale: 2, showBubble: true, alwaysOnTop: true };
  const pet = snap.activePet;
  const stateName = eff.state || 'idle';

  // Bubble: show only during active/noteworthy states (hide in idle/sleeping)
  if (cfg.showBubble && stateName !== 'idle' && stateName !== 'sleeping') {
    bubbleEl.classList.remove('hidden');
    badgeEl.className = `badge ${stateName}`;
    bubbleTextEl.textContent = formatBubbleText(eff);
  } else {
    bubbleEl.classList.add('hidden');
  }

  if (!pet) return;

  const scale = Number(cfg.scale) || 2;
  const fw = Number(pet.frameWidth) || 32;
  const fh = Number(pet.frameHeight) || 32;
  const drawW = fw * scale;
  const drawH = fh * scale;
  lastDrawW = drawW;
  lastDrawH = drawH;

  spriteEl.style.width = `${drawW}px`;
  spriteEl.style.height = `${drawH}px`;

  syncWindowBounds();

  stopAnimation();
  frameIndex = 0;

  if (pet.mode === 'single' || !pet.states) {
    petWrapEl.className = `pet-wrap single state-${stateName}`;
    spriteEl.style.backgroundImage = pet.imageUrl ? `url("${pet.imageUrl}")` : 'none';
    spriteEl.style.backgroundSize = `${drawW}px ${drawH}px`;
    spriteEl.style.backgroundPosition = '0 0';
  } else {
    petWrapEl.className = `pet-wrap spritesheet state-${stateName}`;
    const spec = pet.states[stateName] || pet.states.idle || Object.values(pet.states)[0];
    if (!spec || !spec.dataUrl) {
      spriteEl.style.backgroundImage = 'none';
      return;
    }
    const frames = Math.max(1, Number(spec.frames) || 1);
    const fps = Math.max(1, Number(spec.fps) || 2);

    spriteEl.style.backgroundImage = `url("${spec.dataUrl}")`;
    spriteEl.style.backgroundSize = `${drawW * frames}px ${drawH}px`;
    spriteEl.style.backgroundPosition = '0 0';

    if (frames > 1) {
      frameTimer = setInterval(() => {
        frameIndex = (frameIndex + 1) % frames;
        spriteEl.style.backgroundPosition = `-${frameIndex * drawW}px 0`;
      }, Math.round(1000 / fps));
    }
  }

  renderMenu(snap);
}

function renderMenu(snap) {
  const cfg = snap.config || {};
  const pets = snap.pets || [];

  menuPetsEl.innerHTML = '';
  for (const p of pets) {
    const btn = document.createElement('button');
    btn.className = `menu-item ${p.id === cfg.petId ? 'active' : ''}`;
    btn.textContent = p.source === 'custom' ? `${p.name} (커스텀)` : p.name;
    btn.onclick = async () => {
      menuEl.classList.add('hidden');
      await goApi()?.SelectPet(p.id);
    };
    menuPetsEl.appendChild(btn);
  }

  document.querySelectorAll('.menu-row button[data-scale]').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.scale) === Number(cfg.scale));
  });

  btnBubble.classList.toggle('active', Boolean(cfg.showBubble));
  btnTopmost.classList.toggle('active', Boolean(cfg.alwaysOnTop));
}

// Context menu interactions (only directly on pet)
petWrapEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  menuEl.classList.toggle('hidden');
  syncWindowBounds();
});

document.addEventListener('click', (e) => {
  if (!menuEl.contains(e.target) && !menuEl.classList.contains('hidden')) {
    menuEl.classList.add('hidden');
    syncWindowBounds(false);
  }
});

// Save window position after drag
petWrapEl.addEventListener('mouseup', () => {
  setTimeout(() => {
    goApi()?.SavePosition();
  }, 150);
});

document.querySelectorAll('.menu-row button[data-scale]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    menuEl.classList.add('hidden');
    syncWindowBounds(false);
    await goApi()?.UpdateConfig({ scale: Number(btn.dataset.scale) });
  });
});

btnBubble.addEventListener('click', async () => {
  menuEl.classList.add('hidden');
  syncWindowBounds(false);
  await goApi()?.UpdateConfig({ showBubble: !currentSnap?.config?.showBubble });
});

btnTopmost.addEventListener('click', async () => {
  menuEl.classList.add('hidden');
  syncWindowBounds(false);
  await goApi()?.UpdateConfig({ alwaysOnTop: !currentSnap?.config?.alwaysOnTop });
});

btnHide.addEventListener('click', async () => {
  menuEl.classList.add('hidden');
  await goApi()?.Hide();
});

window.addEventListener('DOMContentLoaded', async () => {
  if (window.runtime?.EventsOn) {
    window.runtime.EventsOn('pet:update', (snap) => renderPet(snap));
  }
  const snap = await goApi()?.GetSnapshot();
  if (snap) renderPet(snap);
});
