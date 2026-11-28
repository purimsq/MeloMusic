// Manage Favorite Artists Sheet Modal (Post-Onboarding Artist Editing)
import { Icons } from './icons.js';
import { ARTISTS } from '../data/artists.js';
import { Storage } from '../services/storage.js';
import { musicSearchService } from '../services/musicSearchService.js';
import { emitToast } from '../utils/uiHelpers.js';

export function showManageArtistsModal({ onSave } = {}) {
  const MIN_ARTISTS = 3;
  const existing = document.getElementById('muse-manage-artists-sheet');
  if (existing) existing.remove();

  const savedSet = new Set(Storage.getFavoriteArtists());
  let allArtists = [...ARTISTS];
  let debounceTimer = null;

  const sheet = document.createElement('div');
  sheet.id = 'muse-manage-artists-sheet';
  sheet.className = 'auth-modal-sheet muse-bottom-sheet';
  sheet.style.zIndex = '1160';

  function renderBubbles(list) {
    return list.map(artist => {
      const selected = savedSet.has(artist.id);
      return `
        <div class="artist-card-bubble ${selected ? 'selected' : ''}" data-id="${artist.id}" data-name="${artist.name}" data-genre="${artist.genre || 'Popular'}">
          <div class="artist-mask-wrap">
            <div style="width: 100%; height: 100%; clip-path: url(#flower-mask-artist); overflow: hidden; background: #222;">
              <img class="artist-mask-img" src="${artist.photo}" alt="${artist.name}" loading="lazy" onerror="this.src='https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80'" />
            </div>
            <div class="artist-check-badge">${Icons.check(14)}</div>
          </div>
          <span class="artist-name-label">${artist.name}</span>
        </div>
      `;
    }).join('');
  }

  sheet.innerHTML = `
    <div class="auth-modal-card muse-sheet-card is-loading-phase" id="manage-artists-card" style="max-height: 84dvh;">
      <div class="sheet-drag-handle"></div>

      <div class="sheet-loading-wrap">
        <div class="ceramic-spinner" style="width: 28px; height: 28px; border-width: 2.5px;"></div>
        <span>Loading your artists...</span>
      </div>

      <div class="sheet-content-wrap">
        <div class="auth-modal-header">
          <div>
            <span style="font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: var(--text-secondary); font-weight: 700;">Your Taste DNA</span>
            <h3 class="auth-modal-title" style="font-size: 19px;">Manage Artists</h3>
          </div>
          <button type="button" class="btn-circle-nav" id="btn-close-manage-artists" title="Close">
            ${Icons.close(18)}
          </button>
        </div>

        <div class="search-input-wrap" style="padding: 10px 14px;">
          ${Icons.search(16)}
          <input type="text" id="manage-artist-search" placeholder="Search any artist worldwide..." autocomplete="off" />
        </div>

        <div class="artist-cloud-container" id="manage-artist-grid" style="max-height: 44dvh; overflow-y: auto; padding: 4px 2px;">
          ${renderBubbles(allArtists)}
        </div>

        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 4px;">
          <span id="manage-artists-count" style="font-size: 12.5px; font-weight: 700; color: ${savedSet.size >= MIN_ARTISTS ? '#1E7227' : '#D32F2F'};">
            ${savedSet.size} selected (min ${MIN_ARTISTS})
          </span>
          <button type="button" class="btn-black-pill" id="btn-save-managed-artists" style="padding: 11px 22px; font-size: 13.5px;">
            Save & Update Mixes
          </button>
        </div>
      </div>
    </div>
  `;

  let revealTimer = null;
  const close = () => {
    clearTimeout(revealTimer);
    sheet.classList.remove('open');
    setTimeout(() => sheet.remove(), 460);
  };

  const grid = sheet.querySelector('#manage-artist-grid');
  const countEl = sheet.querySelector('#manage-artists-count');
  const saveBtn = sheet.querySelector('#btn-save-managed-artists');
  const searchInput = sheet.querySelector('#manage-artist-search');

  const updateStatus = () => {
    const ok = savedSet.size >= MIN_ARTISTS;
    if (countEl) {
      countEl.textContent = ok ? `${savedSet.size} artists selected ✓` : `Select ${MIN_ARTISTS - savedSet.size} more (min ${MIN_ARTISTS})`;
      countEl.style.color = ok ? '#1E7227' : '#D32F2F';
    }
    if (saveBtn) {
      saveBtn.disabled = !ok;
      saveBtn.style.opacity = ok ? '1' : '0.45';
    }
  };

  grid?.addEventListener('click', (e) => {
    const card = e.target.closest('.artist-card-bubble');
    if (!card) return;
    const id = card.dataset.id;
    if (savedSet.has(id)) {
      savedSet.delete(id);
      card.classList.remove('selected');
    } else {
      savedSet.add(id);
      card.classList.add('selected');
    }
    updateStatus();
  });

  searchInput?.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    const q = e.target.value.trim();
    debounceTimer = setTimeout(async () => {
      grid?.querySelectorAll('.artist-card-bubble').forEach(card => {
        const name = (card.dataset.name || '').toLowerCase();
        const genre = (card.dataset.genre || '').toLowerCase();
        card.style.display = (!q || name.includes(q.toLowerCase()) || genre.includes(q.toLowerCase())) ? 'flex' : 'none';
      });

      if (q.length >= 2) {
        const worldwide = await musicSearchService.searchArtistsWorldwide(q);
        let added = false;
        worldwide.forEach(wa => {
          if (!allArtists.some(a => a.name.toLowerCase() === wa.name.toLowerCase())) {
            allArtists.push(wa);
            added = true;
          }
        });
        if (added && grid) {
          grid.innerHTML = renderBubbles(allArtists);
          grid.querySelectorAll('.artist-card-bubble').forEach(card => {
            const name = (card.dataset.name || '').toLowerCase();
            card.style.display = name.includes(q.toLowerCase()) ? 'flex' : 'none';
          });
        }
      }
    }, 260);
  });

  sheet.querySelector('#btn-close-manage-artists')?.addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });

  saveBtn?.addEventListener('click', () => {
    if (savedSet.size < MIN_ARTISTS) {
      emitToast(`Select at least ${MIN_ARTISTS} artists`, false);
      return;
    }
    const nextIds = Array.from(savedSet);
    Storage.setFavoriteArtists(nextIds);
    emitToast('Artists updated & mixes refreshed');
    close();
    if (onSave) onSave(nextIds);
  });

  document.body.appendChild(sheet);
  void sheet.offsetWidth;
  requestAnimationFrame(() => sheet.classList.add('open'));

  revealTimer = setTimeout(() => {
    const card = sheet.querySelector('#manage-artists-card');
    if (card) {
      card.classList.remove('is-loading-phase');
      card.classList.add('is-ready-phase');
    }
  }, 460);
}

