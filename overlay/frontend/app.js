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
let ambientTimer = null;
let frameIndex = 0;
let lastDrawW = 64;
let lastDrawH = 64;
let pendingUpload = null;
let downPos = null;
let isLookingAtCursor = false;
let isDraggingScale = false;
let isDraggingPet = false;
let isRenamingPet = false;

function goApi() {
  return window.go?.main?.App;
}

// =====================================================================
// Pet Mode
// =====================================================================
const stageEl = document.getElementById('stage');
const bubbleEl = document.getElementById('bubble');
const badgeEl = document.getElementById('badge');
const bubbleTextEl = document.getElementById('bubble-text');
const petWrapEl = document.getElementById('pet-wrap');
const spriteEl = document.getElementById('sprite');

function formatBubbleText(eff) {
  const st = eff?.state || 'idle';
  const summary = eff?.summary ? String(eff.summary).trim() : '';
  let text = '대기 중';
  if (st === 'working') {
    if (summary) {
      if (eff?.detail === 'coding') text = `${summary} 수정 중...`;
      else if (eff?.detail === 'reading') text = `${summary} 읽는 중...`;
      else if (eff?.detail === 'terminal') text = `${summary} 실행 중...`;
      else text = `${summary}...`;
    } else {
      text = STATE_LABELS.working[eff?.detail] || STATE_LABELS.working.thinking;
    }
  } else if (st === 'needs_input') {
    if (summary) {
      if (eff?.detail === 'approval') text = `${summary} 승인 대기...`;
      else if (eff?.detail === 'review') text = `${summary} 검토 대기...`;
      else text = `${summary} 확인 필요!`;
    } else {
      if (eff?.detail === 'approval') text = '승인이 필요해요!';
      else if (eff?.detail === 'review') text = '검토가 필요해요!';
      else text = STATE_LABELS.needs_input;
    }
  } else {
    text = STATE_LABELS[st] || '대기 중';
  }
  if ((eff?.activeCount || 0) > 1) {
    text += ` (${eff.activeCount})`;
  }
  return text;
}

function syncPetWindowBounds() {
  const bubbleVisible = !bubbleEl.classList.contains('hidden');
  let w = lastDrawW + 8;
  let h = lastDrawH + 8;
  if (bubbleVisible) {
    w = Math.max(lastDrawW + 16, 210);
    h = lastDrawH + 42;
  }
  goApi()?.ResizeAnchored(Math.round(w), Math.round(h));
}

function stopAnimation() {
  if (frameTimer) {
    clearInterval(frameTimer);
    frameTimer = null;
  }
}

function stopAmbient() {
  if (ambientTimer) {
    clearTimeout(ambientTimer);
    ambientTimer = null;
  }
}

function playSpriteSheetSpec(spec, drawW, drawH) {
  stopAnimation();
  frameIndex = 0;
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

function scheduleAmbientCycle(pet, drawW, drawH) {
  stopAmbient();
  const motions = (pet.idleMotions || []).filter((k) => k !== 'idle' && pet.states?.[k]);
  if (motions.length === 0) return;

  ambientTimer = setTimeout(() => {
    if (!currentSnap || (currentSnap.effective?.state || 'idle') !== 'idle') return;
    const pick = motions[Math.floor(Math.random() * motions.length)];
    const spec = pet.states[pick];
    playSpriteSheetSpec(spec, drawW, drawH);

    const loopMs = Math.max(1800, Math.round(((spec.frames || 4) / (spec.fps || 6)) * 1000 * 2));
    ambientTimer = setTimeout(() => {
      if (!currentSnap || (currentSnap.effective?.state || 'idle') !== 'idle') return;
      playSpriteSheetSpec(pet.states.idle, drawW, drawH);
      scheduleAmbientCycle(pet, drawW, drawH);
    }, loopMs);
  }, 4500);
}

function renderPet(snap) {
  currentSnap = snap;
  const eff = snap.effective || { state: 'idle', detail: '' };
  const cfg = snap.config || { scale: 2, showBubble: true, alwaysOnTop: true };
  const pet = snap.activePet;
  const stateName = eff.state || 'idle';

  if (cfg.showBubble && stateName !== 'idle' && stateName !== 'sleeping') {
    bubbleEl.classList.remove('hidden');
    bubbleEl.classList.toggle('working', stateName === 'working');
    bubbleEl.classList.toggle('needs-input', stateName === 'needs_input');
    badgeEl.className = `badge ${stateName}`;
    bubbleTextEl.textContent = formatBubbleText(eff);
  } else {
    bubbleEl.classList.add('hidden');
    bubbleEl.classList.remove('working', 'needs-input');
  }

  if (!pet) return;

  const scale = Number(cfg.scale) || 2;
  const fw = Number(pet.frameWidth) || 32;
  const fh = Number(pet.frameHeight) || 32;
  const drawW = Math.round(fw * scale);
  const drawH = Math.round(fh * scale);
  lastDrawW = drawW;
  lastDrawH = drawH;

  spriteEl.style.width = `${drawW}px`;
  spriteEl.style.height = `${drawH}px`;
  spriteEl.classList.toggle('smooth', fw > 32);

  syncPetWindowBounds();
  if (isDraggingPet) return;
  stopAnimation();
  stopAmbient();
  isLookingAtCursor = false;
  spriteEl.style.transform = '';
  frameIndex = 0;

  if (pet.mode === 'single' || !pet.states) {
    petWrapEl.className = `pet-wrap single state-${stateName}`;
    spriteEl.style.backgroundImage = pet.imageUrl ? `url("${pet.imageUrl}")` : 'none';
    spriteEl.style.backgroundSize = 'contain';
    spriteEl.style.backgroundPosition = 'center';
  } else {
    petWrapEl.className = `pet-wrap spritesheet state-${stateName}`;
    const spec = pet.states[stateName] || pet.states.idle || Object.values(pet.states)[0];
    playSpriteSheetSpec(spec, drawW, drawH);
    if (stateName === 'idle') {
      scheduleAmbientCycle(pet, drawW, drawH);
    }
  }
}

function applyCursorLook(ev) {
  if (!currentSnap?.activePet || isDraggingPet) return;
  const stateName = currentSnap.effective?.state || 'idle';
  const enabled = currentSnap.config?.followCursor !== false;
  const pet = currentSnap.activePet;

  if (!ev?.active || !enabled || stateName !== 'idle') {
    if (isLookingAtCursor) {
      isLookingAtCursor = false;
      spriteEl.style.transform = '';
      if (pet.mode === 'spritesheet' && stateName === 'idle') {
        playSpriteSheetSpec(pet.states?.idle, lastDrawW, lastDrawH);
        scheduleAmbientCycle(pet, lastDrawW, lastDrawH);
      }
    }
    return;
  }

  const dx = Number(ev.dx) || 0;
  const dy = Number(ev.dy) || 0;
  const lookSpec = pet.states?.motion_5;

  if (pet.mode === 'spritesheet' && lookSpec && lookSpec.dataUrl) {
    isLookingAtCursor = true;
    stopAnimation();
    stopAmbient();
    spriteEl.style.transform = '';

    const frames = Math.max(1, Number(lookSpec.frames) || 1);
    let idx = 0;
    if (dx < -140) {
      idx = 1; // far left
    } else if (dx < -55) {
      idx = dy < -40 ? 2 : 3; // up-left / slight left
    } else if (dx > 140) {
      idx = 5; // far right
    } else if (dx > 55) {
      idx = 4; // slight right
    } else {
      idx = 0; // center
    }
    if (idx >= frames) idx = frames - 1;

    spriteEl.style.backgroundImage = `url("${lookSpec.dataUrl}")`;
    spriteEl.style.backgroundSize = `${lastDrawW * frames}px ${lastDrawH}px`;
    spriteEl.style.backgroundPosition = `-${idx * lastDrawW}px 0`;
  } else {
    isLookingAtCursor = true;
    if (dx < -40) {
      spriteEl.style.transform = 'scaleX(-1)';
    } else if (dx > 40) {
      spriteEl.style.transform = 'scaleX(1)';
    }
  }
}

function applyPetDrag(ev) {
  if (!currentSnap?.activePet) return;
  const pet = currentSnap.activePet;
  if (ev?.dragging) {
    if (isDraggingPet) return;
    isDraggingPet = true;
    isLookingAtCursor = false;
    stopAmbient();
    spriteEl.style.transform = '';
    petWrapEl.classList.add('dragging');

    if (pet.mode === 'spritesheet' && pet.states) {
      const dragSpec =
        pet.states.needs_input ||
        pet.states.success ||
        pet.states.working ||
        pet.states.idle;
      if (dragSpec) {
        playSpriteSheetSpec(dragSpec, lastDrawW, lastDrawH);
      }
    }
  } else {
    if (!isDraggingPet) return;
    isDraggingPet = false;
    petWrapEl.classList.remove('dragging');
    renderPet(currentSnap);
  }
}

function initPetMode(snap) {
  stageEl.classList.remove('hidden');
  if (snap) renderPet(snap);

  if (window.runtime?.EventsOn) {
    window.runtime.EventsOn('pet:update', (s) => renderPet(s));
    window.runtime.EventsOn('pet:look', (ev) => applyCursorLook(ev));
    window.runtime.EventsOn('pet:drag', (ev) => applyPetDrag(ev));
  }

  petWrapEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    goApi()?.OpenPanel('settings');
  });

  petWrapEl.addEventListener('dblclick', () => {
    goApi()?.OpenPanel('settings');
  });

  petWrapEl.addEventListener('mousedown', (e) => {
    if (e.button === 0) {
      downPos = { x: e.screenX, y: e.screenY };
    }
  });

  petWrapEl.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    const moved = downPos
      ? Math.hypot(e.screenX - downPos.x, e.screenY - downPos.y)
      : 10;
    downPos = null;

    if (moved < 4 && currentSnap?.activePet?.mode === 'spritesheet') {
      const pet = currentSnap.activePet;
      const motions = (pet.idleMotions || []).filter((k) => k !== 'idle' && pet.states?.[k]);
      if (motions.length > 0 && (currentSnap.effective?.state || 'idle') === 'idle') {
        stopAmbient();
        const pick = motions[Math.floor(Math.random() * motions.length)];
        const spec = pet.states[pick];
        playSpriteSheetSpec(spec, lastDrawW, lastDrawH);
        const loopMs = Math.max(1600, Math.round(((spec.frames || 4) / (spec.fps || 6)) * 1000 * 2));
        ambientTimer = setTimeout(() => {
          if (!currentSnap || (currentSnap.effective?.state || 'idle') !== 'idle') return;
          playSpriteSheetSpec(pet.states.idle, lastDrawW, lastDrawH);
          scheduleAmbientCycle(pet, lastDrawW, lastDrawH);
        }, loopMs);
        return;
      }
    }

    setTimeout(() => {
      goApi()?.SavePosition();
    }, 150);
  });
}

// =====================================================================
// Panel Mode (Usage & Settings)
// =====================================================================
const panelRootEl = document.getElementById('panel-root');
const tabBtnUsage = document.getElementById('tab-btn-usage');
const tabBtnSettings = document.getElementById('tab-btn-settings');
const tabUsagePane = document.getElementById('tab-usage');
const tabSettingsPane = document.getElementById('tab-settings');
const usageContentEl = document.getElementById('usage-content');
const petCollapseBtn = document.getElementById('pet-collapse-btn');
const petGridWrap = document.getElementById('pet-grid-wrap');
const activePetPill = document.getElementById('active-pet-pill');
const petGridEl = document.getElementById('pet-grid');
const scaleSlider = document.getElementById('scale-slider');
const scaleValueEl = document.getElementById('scale-value');
const btnRefreshUsage = document.getElementById('btn-refresh-usage');
const btnClosePanel = document.getElementById('btn-close-panel');
const btnPickImage = document.getElementById('btn-pick-image');
const uploadPreviewBox = document.getElementById('upload-preview-box');
const uploadPreviewImg = document.getElementById('upload-preview-img');
const uploadDetectBadge = document.getElementById('upload-detect-badge');
const uploadNameInput = document.getElementById('upload-name-input');
const btnSavePet = document.getElementById('btn-save-pet');
const btnCancelUpload = document.getElementById('btn-cancel-upload');
const chkBubble = document.getElementById('chk-bubble');
const chkTopmost = document.getElementById('chk-topmost');
const chkFollow = document.getElementById('chk-follow');

function switchTab(tab) {
  const isUsage = tab === 'usage';
  tabBtnUsage.classList.toggle('active', isUsage);
  tabBtnSettings.classList.toggle('active', !isUsage);
  tabUsagePane.classList.toggle('hidden', !isUsage);
  tabSettingsPane.classList.toggle('hidden', isUsage);
  btnRefreshUsage.classList.toggle('hidden', !isUsage);

  if (isUsage) {
    loadUsage();
  }
}

async function loadUsage() {
  usageContentEl.innerHTML = '<div class="muted">활동 통계를 불러오는 중...</div>';
  const stats = await goApi()?.GetLocalStats();
  if (!stats) {
    usageContentEl.innerHTML = '<div class="usage-fallback">활동 통계를 가져올 수 없습니다.</div>';
    return;
  }

  const today = stats.today || {};
  const week = stats.week || {};
  const topTools = stats.topTools || [];

  const toolsHtml =
    topTools.length > 0
      ? topTools
          .map(
            (t) => `
          <div class="tool-row">
            <span>${escapeHtml(t.name)}</span>
            <span class="tool-count">${t.count}회</span>
          </div>`
          )
          .join('')
      : '<div class="muted">오늘 실행된 툴 기록이 아직 없습니다.</div>';

  usageContentEl.innerHTML = `
    <div class="section">
      <div class="section-title">오늘의 활동 (${escapeHtml(stats.date || '')})</div>
      <div class="stats-grid">
        <div class="stat-card">
          <span class="stat-value">${today.turns || 0}</span>
          <span class="stat-label">대화 턴</span>
        </div>
        <div class="stat-card">
          <span class="stat-value">${today.toolCalls || 0}</span>
          <span class="stat-label">툴 실행</span>
        </div>
        <div class="stat-card">
          <span class="stat-value">${today.activeMinutes || 0}분</span>
          <span class="stat-label">활성 시간</span>
        </div>
        <div class="stat-card">
          <span class="stat-value">${today.sessions || 0}</span>
          <span class="stat-label">대화 세션</span>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">최근 7일 요약</div>
      <div class="week-summary">
        <span>턴 ${week.turns || 0}</span>
        <span>툴 ${week.toolCalls || 0}</span>
        <span>${week.activeMinutes || 0}분</span>
        <span>오류 ${week.errors || 0}</span>
      </div>
    </div>

    <div class="section">
      <div class="section-title">오늘 자주 쓴 툴</div>
      <div class="tool-list">${toolsHtml}</div>
    </div>

    <div class="future-note">
      ※ Antigravity 공식 플러그인 사용량(%) API가 제공되면 남은 할당량 표시를 연동할 예정입니다.
    </div>
  `;
}

function renderSettings(snap) {
  currentSnap = snap;
  const cfg = snap?.config || {};
  const pets = snap?.pets || [];

  petGridEl.innerHTML = '';
  for (const p of pets) {
    const card = document.createElement('div');
    card.className = `pet-card ${p.id === cfg.petId ? 'active' : ''}`;
    card.onclick = async () => {
      const next = await goApi()?.SelectPet(p.id);
      if (next) renderSettings(next);
    };

    const thumb = document.createElement('div');
    thumb.className = `pet-thumb-box ${p.source === 'custom' ? 'smooth' : ''}`;
    if (p.thumbUrl) {
      thumb.style.backgroundImage = `url("${p.thumbUrl}")`;
      const frames = Number(p.thumbFrames) || 1;
      if (p.mode === 'spritesheet' && frames > 1) {
        thumb.style.backgroundSize = `${44 * frames}px 44px`;
        thumb.style.backgroundPosition = '0 0';
      } else {
        thumb.style.backgroundSize = 'contain';
        thumb.style.backgroundPosition = 'center';
      }
    }

    const nameSpan = document.createElement('span');
    nameSpan.className = 'pet-card-name';
    nameSpan.textContent = p.name;

    card.appendChild(thumb);
    card.appendChild(nameSpan);

    if (p.source === 'custom') {
      const renameBtn = document.createElement('button');
      renameBtn.className = 'pet-rename-btn';
      renameBtn.title = '이름 변경';
      renameBtn.textContent = '✎';
      renameBtn.onclick = (e) => {
        e.stopPropagation();
        isRenamingPet = true;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'pet-rename-input';
        input.value = p.name;
        input.onclick = (ev) => ev.stopPropagation();
        let committed = false;
        const commit = async () => {
          if (committed) return;
          committed = true;
          isRenamingPet = false;
          const nextName = input.value.trim();
          if (nextName && nextName !== p.name) {
            const next = await goApi()?.RenameCustomPet(p.id, nextName);
            if (next) renderSettings(next);
          } else {
            renderSettings(currentSnap);
          }
        };
        input.onkeydown = (ev) => {
          if (ev.key === 'Enter') commit();
          if (ev.key === 'Escape') {
            committed = true;
            isRenamingPet = false;
            renderSettings(currentSnap);
          }
        };
        input.onblur = commit;
        nameSpan.replaceWith(input);
        input.focus();
        input.select();
      };
      card.appendChild(renameBtn);

      const delBtn = document.createElement('button');
      delBtn.className = 'pet-del-btn';
      delBtn.title = '삭제';
      delBtn.textContent = '✕';
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        const next = await goApi()?.DeleteCustomPet(p.id);
        if (next) renderSettings(next);
      };
      card.appendChild(delBtn);
    }

    petGridEl.appendChild(card);
  }

  const activePet = pets.find((p) => p.id === cfg.petId);
  if (activePetPill) {
    activePetPill.textContent = activePet ? activePet.name : cfg.petId || '';
  }

  if (!isDraggingScale) {
    const pct = Math.round((Number(cfg.scale) || 2) * 100);
    scaleSlider.value = String(pct);
    updateSliderVisual(pct);
  }
  chkBubble.checked = Boolean(cfg.showBubble);
  chkTopmost.checked = Boolean(cfg.alwaysOnTop);
  chkFollow.checked = cfg.followCursor !== false;

  const collapsed = Boolean(cfg.petPickerCollapsed);
  petGridWrap.classList.toggle('collapsed', collapsed);
  petCollapseBtn.classList.toggle('collapsed', collapsed);
}

function updateSliderVisual(pct) {
  scaleValueEl.textContent = `${pct}%`;
  const ratio = ((pct - 50) / (300 - 50)) * 100;
  scaleSlider.style.background = `linear-gradient(to right, #60a5fa 0%, #60a5fa ${ratio}%, #2e2e36 ${ratio}%, #2e2e36 100%)`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initPanelMode(snap, initialTab) {
  panelRootEl.classList.remove('hidden');
  renderSettings(snap);
  switchTab(initialTab || 'usage');

  if (window.runtime?.EventsOn) {
    window.runtime.EventsOn('pet:update', (s) => {
      if (!isDraggingScale && !isRenamingPet) renderSettings(s);
    });
  }

  tabBtnUsage.addEventListener('click', () => switchTab('usage'));
  tabBtnSettings.addEventListener('click', () => switchTab('settings'));
  btnRefreshUsage.addEventListener('click', () => loadUsage());
  btnClosePanel.addEventListener('click', () => goApi()?.ClosePanel());

  petCollapseBtn.addEventListener('click', async () => {
    const collapsed = petGridWrap.classList.toggle('collapsed');
    petCollapseBtn.classList.toggle('collapsed', collapsed);
    await goApi()?.UpdateConfig({ petPickerCollapsed: collapsed });
  });

  let scaleThrottle = null;
  let lastScaleSent = 0;

  scaleSlider.addEventListener('pointerdown', () => {
    isDraggingScale = true;
  });
  scaleSlider.addEventListener('mousedown', () => {
    isDraggingScale = true;
  });
  window.addEventListener('pointerup', () => {
    isDraggingScale = false;
  });
  window.addEventListener('mouseup', () => {
    isDraggingScale = false;
  });

  scaleSlider.addEventListener('input', () => {
    isDraggingScale = true;
    const pct = Number(scaleSlider.value);
    updateSliderVisual(pct);
    const ratio = pct / 100;
    const now = Date.now();
    if (now - lastScaleSent >= 80) {
      lastScaleSent = now;
      goApi()?.SetScale(ratio);
    } else {
      clearTimeout(scaleThrottle);
      scaleThrottle = setTimeout(() => {
        lastScaleSent = Date.now();
        goApi()?.SetScale(Number(scaleSlider.value) / 100);
      }, 80);
    }
  });

  scaleSlider.addEventListener('change', () => {
    clearTimeout(scaleThrottle);
    isDraggingScale = false;
    const ratio = Number(scaleSlider.value) / 100;
    goApi()?.SetScale(ratio);
  });

  chkBubble.addEventListener('change', async () => {
    const next = await goApi()?.UpdateConfig({ showBubble: chkBubble.checked });
    if (next) renderSettings(next);
  });

  chkTopmost.addEventListener('change', async () => {
    const next = await goApi()?.UpdateConfig({ alwaysOnTop: chkTopmost.checked });
    if (next) renderSettings(next);
  });

  chkFollow.addEventListener('change', async () => {
    const next = await goApi()?.UpdateConfig({ followCursor: chkFollow.checked });
    if (next) renderSettings(next);
  });

  btnPickImage.addEventListener('click', async () => {
    const res = await goApi()?.PickPetImage();
    if (!res || res.cancelled === 'true' || !res.path) return;
    pendingUpload = res;
    uploadPreviewImg.src = res.previewUrl || '';
    uploadNameInput.value = res.suggestedName || 'My Pet';
    if (res.detectedInfo) {
      uploadDetectBadge.textContent = res.detectedInfo;
      uploadDetectBadge.classList.remove('hidden');
    } else {
      uploadDetectBadge.classList.add('hidden');
    }
    uploadPreviewBox.classList.remove('hidden');
  });

  btnCancelUpload.addEventListener('click', () => {
    pendingUpload = null;
    uploadPreviewBox.classList.add('hidden');
  });

  btnSavePet.addEventListener('click', async () => {
    if (!pendingUpload?.path) return;
    const name = uploadNameInput.value.trim() || pendingUpload.suggestedName;
    const next = await goApi()?.SaveCustomPet(name, pendingUpload.path);
    pendingUpload = null;
    uploadPreviewBox.classList.add('hidden');
    if (next) renderSettings(next);
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  const boot = (await goApi()?.GetBootMode()) || { mode: 'pet', tab: 'usage' };
  const snap = await goApi()?.GetSnapshot();
  if (boot.mode === 'panel') {
    initPanelMode(snap, boot.tab);
  } else {
    initPetMode(snap);
  }
});
