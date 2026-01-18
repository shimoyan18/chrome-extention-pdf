/**
 * Slide & E-book to PDF Saver - Content Script
 * 
 * ページ遷移を検知して自動キャプチャする方式
 */

(function () {
  if (window.slidePdfSaverInitialized) {
    const panel = document.getElementById('spds-panel');
    if (panel) panel.style.display = 'block';
    return;
  }
  window.slidePdfSaverInitialized = true;

  // 状態管理
  let state = {
    isWatching: false,      // 監視中かどうか
    pageCount: 0,
    images: [],
    isMinimized: false,
    observer: null,         // MutationObserver
    lastCaptureTime: 0,     // 最後のキャプチャ時刻（重複防止）
    captureDelay: 500       // キャプチャまでの待機時間（msミリ秒）
  };

  // パネル作成
  function createPanel() {
    const existing = document.getElementById('spds-panel');
    if (existing) existing.remove();

    const panel = document.createElement('div');
    panel.id = 'spds-panel';
    panel.innerHTML = `
      <style>
        #spds-panel {
          position: fixed;
          top: 10px;
          right: 10px;
          background: rgba(20, 20, 35, 0.95);
          border-radius: 10px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.4);
          z-index: 2147483647;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          color: white;
          font-size: 12px;
          cursor: move;
          user-select: none;
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255,255,255,0.1);
          min-width: 160px;
        }
        #spds-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px 10px;
          background: rgba(255,255,255,0.05);
          border-radius: 10px 10px 0 0;
          border-bottom: 1px solid rgba(255,255,255,0.1);
        }
        #spds-header.minimized { border-radius: 10px; border-bottom: none; }
        #spds-title { font-weight: 600; font-size: 11px; color: #e94560; }
        #spds-header-btns { display: flex; gap: 6px; }
        #spds-header-btns button {
          background: none; border: none; color: rgba(255,255,255,0.5);
          cursor: pointer; font-size: 12px; padding: 2px 4px;
        }
        #spds-header-btns button:hover { color: white; }
        #spds-body { padding: 10px; }
        #spds-body.hidden { display: none; }
        #spds-status-row {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: 10px; padding: 6px 8px;
          background: rgba(255,255,255,0.05); border-radius: 6px;
        }
        #spds-dot {
          width: 8px; height: 8px; background: #6c757d; border-radius: 50%; margin-right: 6px;
        }
        #spds-dot.active { background: #28a745; animation: spds-pulse 1.5s infinite; }
        @keyframes spds-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        #spds-count { font-size: 20px; font-weight: bold; color: #667eea; }
        #spds-info {
          font-size: 10px; color: rgba(255,255,255,0.5); margin-bottom: 10px;
          line-height: 1.4; padding: 6px; background: rgba(255,255,255,0.03);
          border-radius: 4px;
        }
        #spds-btns { display: flex; flex-direction: column; gap: 6px; }
        .spds-btn {
          padding: 10px 12px; border: none; border-radius: 6px;
          font-size: 11px; font-weight: 600; cursor: pointer;
          display: flex; align-items: center; justify-content: center; gap: 6px;
          transition: all 0.2s;
        }
        .spds-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        #spds-watch { background: linear-gradient(135deg, #667eea, #764ba2); color: white; }
        #spds-watch.active { background: linear-gradient(135deg, #28a745, #20c997); }
        #spds-generate { background: linear-gradient(135deg, #e94560, #ff6b6b); color: white; }
        #spds-manual { background: rgba(255,255,255,0.1); color: white; border: 1px solid rgba(255,255,255,0.2); }
        #spds-capture-flash {
          position: fixed; top: 0; left: 0; right: 0; bottom: 0;
          background: white; opacity: 0; pointer-events: none;
          z-index: 2147483646; transition: opacity 0.1s;
        }
        #spds-capture-flash.flash { opacity: 0.3; }
      </style>
      <div id="spds-capture-flash"></div>
      <div id="spds-header">
        <span id="spds-title">📄 PDF Saver</span>
        <div id="spds-header-btns">
          <button id="spds-minimize" title="最小化">−</button>
          <button id="spds-close" title="閉じる">×</button>
        </div>
      </div>
      <div id="spds-body">
        <div id="spds-status-row">
          <div style="display:flex;align-items:center;">
            <span id="spds-dot"></span>
            <span id="spds-status-text">停止中</span>
          </div>
          <div><span id="spds-count">0</span> 枚</div>
        </div>
        <div id="spds-info">
          💡 監視開始後、ページをめくると<br>自動的にキャプチャされます
        </div>
        <div id="spds-btns">
          <button class="spds-btn" id="spds-watch">👁 ページ監視 開始</button>
          <button class="spds-btn" id="spds-generate" disabled>⬇ PDF生成</button>
          <button class="spds-btn" id="spds-manual">📸 今のページを追加</button>
        </div>
      </div>
    `;
    document.body.appendChild(panel);
    setupEvents();
    makeDraggable(panel);
  }

  function setupEvents() {
    document.getElementById('spds-watch').onclick = toggleWatch;
    document.getElementById('spds-generate').onclick = generatePDF;
    document.getElementById('spds-manual').onclick = () => captureCurrentPage(true);
    document.getElementById('spds-close').onclick = () => {
      document.getElementById('spds-panel').style.display = 'none';
    };
    document.getElementById('spds-minimize').onclick = toggleMinimize;
  }

  function toggleMinimize() {
    state.isMinimized = !state.isMinimized;
    const body = document.getElementById('spds-body');
    const header = document.getElementById('spds-header');
    const btn = document.getElementById('spds-minimize');
    if (state.isMinimized) {
      body.classList.add('hidden');
      header.classList.add('minimized');
      btn.textContent = '+';
    } else {
      body.classList.remove('hidden');
      header.classList.remove('minimized');
      btn.textContent = '−';
    }
  }

  function makeDraggable(panel) {
    let dragging = false, ox, oy;
    panel.onmousedown = (e) => {
      if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT') return;
      dragging = true;
      ox = e.clientX - panel.offsetLeft;
      oy = e.clientY - panel.offsetTop;
    };
    document.onmousemove = (e) => {
      if (!dragging) return;
      panel.style.left = (e.clientX - ox) + 'px';
      panel.style.top = (e.clientY - oy) + 'px';
      panel.style.right = 'auto';
    };
    document.onmouseup = () => dragging = false;
  }

  function updateUI() {
    const dot = document.getElementById('spds-dot');
    const text = document.getElementById('spds-status-text');
    const count = document.getElementById('spds-count');
    const watchBtn = document.getElementById('spds-watch');
    const genBtn = document.getElementById('spds-generate');

    if (!dot) return;
    count.textContent = state.pageCount;
    genBtn.disabled = state.pageCount === 0;

    if (state.isWatching) {
      dot.classList.add('active');
      text.textContent = '監視中';
      watchBtn.textContent = '⏹ 監視 停止';
      watchBtn.classList.add('active');
    } else {
      dot.classList.remove('active');
      text.textContent = '停止中';
      watchBtn.textContent = '👁 ページ監視 開始';
      watchBtn.classList.remove('active');
    }
  }

  // フラッシュエフェクト
  function showCaptureFlash() {
    const flash = document.getElementById('spds-capture-flash');
    if (!flash) return;
    flash.classList.add('flash');
    setTimeout(() => flash.classList.remove('flash'), 150);
  }

  // 現在のページをキャプチャ
  async function captureCurrentPage(manual = false) {
    // 重複キャプチャ防止（500ms以内の連続キャプチャを無視）
    const now = Date.now();
    if (!manual && now - state.lastCaptureTime < 500) {
      console.log('重複キャプチャをスキップ');
      return;
    }
    state.lastCaptureTime = now;

    try {
      const res = await chrome.runtime.sendMessage({ action: 'captureVisible' });
      if (res?.success) {
        state.images.push(res.imageData);
        state.pageCount = state.images.length;
        updateUI();
        showCaptureFlash();
        console.log('キャプチャ成功:', state.pageCount, '枚目');
      }
    } catch (e) {
      console.error('キャプチャエラー:', e);
    }
  }

  // ページ変更の監視を開始/停止
  function toggleWatch() {
    if (state.isWatching) {
      stopWatching();
    } else {
      startWatching();
    }
  }

  function startWatching() {
    if (state.isWatching) return;

    state.isWatching = true;
    state.images = [];
    state.pageCount = 0;

    // 最初のページをキャプチャ
    setTimeout(() => captureCurrentPage(true), 300);

    // MutationObserverでDOM変更を監視
    state.observer = new MutationObserver((mutations) => {
      // 大きな変更があった場合のみキャプチャ
      let significantChange = false;

      for (const mutation of mutations) {
        // パネル自身の変更は無視
        if (mutation.target.id?.startsWith('spds-') ||
          mutation.target.closest?.('#spds-panel')) {
          continue;
        }

        // 子ノードの追加/削除
        if (mutation.type === 'childList' &&
          (mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0)) {
          // 大きな要素の変更をチェック
          for (const node of mutation.addedNodes) {
            if (node.nodeType === 1 && node.offsetHeight > 100) {
              significantChange = true;
              break;
            }
          }
        }

        // 属性の変更（class, src, styleなど）
        if (mutation.type === 'attributes') {
          const attr = mutation.attributeName;
          if (['src', 'class', 'style'].includes(attr)) {
            const target = mutation.target;
            if (target.offsetHeight > 100 || target.offsetWidth > 100) {
              significantChange = true;
            }
          }
        }

        if (significantChange) break;
      }

      if (significantChange && state.isWatching) {
        // 少し待ってからキャプチャ（レンダリング完了を待つ）
        setTimeout(() => {
          if (state.isWatching) captureCurrentPage(false);
        }, state.captureDelay);
      }
    });

    // 監視を開始
    state.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src', 'class', 'style', 'data-page', 'data-index']
    });

    // キーボードイベントも監視（矢印キーでのページ送り検知）
    document.addEventListener('keydown', handleKeyDown);

    updateUI();
    console.log('ページ監視を開始しました');
  }

  function stopWatching() {
    state.isWatching = false;

    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }

    document.removeEventListener('keydown', handleKeyDown);

    updateUI();
    console.log('ページ監視を停止しました');
  }

  // キーボードイベントハンドラー
  function handleKeyDown(e) {
    // 矢印キー、Page Up/Down、Space などでキャプチャをトリガー
    const triggerKeys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown',
      'PageUp', 'PageDown', 'Space', ' '];

    if (triggerKeys.includes(e.key) && state.isWatching) {
      // 少し待ってからキャプチャ（ページ遷移アニメーション完了を待つ）
      setTimeout(() => {
        if (state.isWatching) captureCurrentPage(false);
      }, state.captureDelay);
    }
  }

  // PDF生成
  async function generatePDF() {
    if (state.images.length === 0) return alert('キャプチャされた画像がありません');

    // 監視を停止
    stopWatching();

    document.getElementById('spds-status-text').textContent = 'PDF生成中...';

    try {
      const res = await chrome.runtime.sendMessage({
        action: 'generatePDF',
        images: state.images
      });

      if (res?.success) {
        alert(`PDF生成完了！\n${state.images.length}ページ`);
        state.images = [];
        state.pageCount = 0;
        updateUI();
      } else {
        alert('PDF生成に失敗: ' + (res?.error || '不明なエラー'));
      }
    } catch (e) {
      alert('エラー: ' + e.message);
    }

    document.getElementById('spds-status-text').textContent = '停止中';
  }

  // メッセージリスナー
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'showPanel') {
      const panel = document.getElementById('spds-panel');
      if (panel) panel.style.display = 'block';
      else createPanel();
      sendResponse({ success: true });
    }
    return true;
  });

  createPanel();
  console.log('Slide PDF Saver: 初期化完了');
})();
