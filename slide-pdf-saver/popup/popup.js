/**
 * Slide & E-book to PDF Saver - Popup Script
 * 
 * ポップアップUIのロジックを担当
 * - 開始/停止ボタンの制御
 * - バックグラウンドスクリプトとのメッセージング
 * - jsPDFを使用したPDF生成（ポップアップ側で実行）
 */

// ========================================
// DOM要素の取得
// ========================================
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const pageCountEl = document.getElementById('pageCount');
const statusTextEl = document.getElementById('statusText');
const statusBadgeEl = document.getElementById('statusBadge');
const delayInput = document.getElementById('delayInput');

// ========================================
// 状態管理
// ========================================
let isCapturing = false;

/**
 * UIの状態を更新する
 * @param {boolean} capturing - キャプチャ中かどうか
 * @param {number} pageCount - 現在のページ数
 */
function updateUI(capturing, pageCount) {
  isCapturing = capturing;

  // ボタンの有効/無効を切り替え
  startBtn.disabled = capturing;
  stopBtn.disabled = !capturing;
  delayInput.disabled = capturing;

  // ステータス表示を更新
  if (capturing) {
    statusTextEl.textContent = 'キャプチャ中...';
    statusBadgeEl.classList.add('capturing');
    document.querySelector('.status-dot').classList.add('active');
  } else {
    statusTextEl.textContent = '待機中';
    statusBadgeEl.classList.remove('capturing');
    document.querySelector('.status-dot').classList.remove('active');
  }

  // ページカウンターを更新
  pageCountEl.textContent = pageCount;
}

/**
 * 現在の状態をバックグラウンドから取得して表示を更新
 */
async function syncStatus() {
  try {
    const response = await chrome.runtime.sendMessage({ action: 'getStatus' });
    if (response) {
      updateUI(response.isCapturing, response.pageCount);
    }
  } catch (error) {
    console.log('ステータス取得エラー:', error);
  }
}

// ========================================
// イベントリスナー
// ========================================

/**
 * 「キャプチャ開始」ボタンのクリックハンドラー
 */
startBtn.addEventListener('click', async () => {
  // 入力された待機時間を取得（秒 → ミリ秒に変換）
  const delay = parseFloat(delayInput.value) * 1000;

  // 待機時間のバリデーション
  if (delay < 500 || delay > 10000) {
    alert('待機時間は0.5〜10秒の範囲で入力してください');
    return;
  }

  try {
    // バックグラウンドにキャプチャ開始を指示
    const response = await chrome.runtime.sendMessage({
      action: 'startCapture',
      delay: delay
    });

    if (response && response.success) {
      updateUI(true, 0);
    } else {
      alert('キャプチャの開始に失敗しました: ' + (response?.error || '不明なエラー'));
    }
  } catch (error) {
    console.error('開始エラー:', error);
    alert('キャプチャの開始に失敗しました');
  }
});

/**
 * 「停止 & PDF生成」ボタンのクリックハンドラー
 */
stopBtn.addEventListener('click', async () => {
  try {
    // ボタンを無効化して処理中表示
    stopBtn.disabled = true;
    stopBtn.innerHTML = '<span class="btn-icon">⏳</span> PDF生成中...';
    statusTextEl.textContent = 'PDF生成中...';

    // バックグラウンドにキャプチャ停止を指示し、画像データを取得
    const response = await chrome.runtime.sendMessage({ action: 'stopCapture' });

    if (response && response.success) {
      // ポップアップ側でPDFを生成
      await generateAndDownloadPDF(response.images);

      // 画像データをクリア
      await chrome.runtime.sendMessage({ action: 'clearImages' });

      updateUI(false, 0);
      alert(`PDF生成完了！\n${response.pageCount}ページをダウンロードしました。`);
    } else {
      alert('PDF生成に失敗しました: ' + (response?.error || '不明なエラー'));
      updateUI(false, 0);
    }
  } catch (error) {
    console.error('停止エラー:', error);
    alert('PDF生成に失敗しました: ' + error.message);
    updateUI(false, 0);
  } finally {
    // ボタンを元に戻す
    stopBtn.innerHTML = '<span class="btn-icon">⬇</span> 停止 & PDF生成';
  }
});

// ========================================
// PDF生成（ポップアップ側で実行）
// ========================================

/**
 * 画像配列からPDFを生成してダウンロードする
 * @param {string[]} images - Base64形式の画像データ配列
 */
async function generateAndDownloadPDF(images) {
  // jsPDFが読み込まれているか確認
  if (typeof jspdf === 'undefined') {
    throw new Error('jsPDFライブラリが読み込まれていません');
  }

  const { jsPDF } = jspdf;

  // 最初の画像のサイズを取得してPDFのサイズを決定
  const firstImageSize = await getImageDimensions(images[0]);

  // 横向きPDFを作成（画像のアスペクト比に基づく）
  const pdf = new jsPDF({
    orientation: firstImageSize.width > firstImageSize.height ? 'landscape' : 'portrait',
    unit: 'px',
    format: [firstImageSize.width, firstImageSize.height]
  });

  // 各画像をPDFに追加
  for (let i = 0; i < images.length; i++) {
    // 進捗表示
    statusTextEl.textContent = `PDF生成中... (${i + 1}/${images.length})`;

    if (i > 0) {
      // 2ページ目以降は新しいページを追加
      const imgSize = await getImageDimensions(images[i]);
      pdf.addPage([imgSize.width, imgSize.height], imgSize.width > imgSize.height ? 'landscape' : 'portrait');
    }

    // 画像を現在のページに追加
    const imgSize = await getImageDimensions(images[i]);
    pdf.addImage(images[i], 'PNG', 0, 0, imgSize.width, imgSize.height);
  }

  // PDFをダウンロード
  const fileName = `captured_${getTimestamp()}.pdf`;
  pdf.save(fileName);
}

/**
 * 画像のサイズを取得する
 * @param {string} dataUrl - Base64形式の画像データ
 * @returns {Promise<Object>} width, heightを持つオブジェクト
 */
function getImageDimensions(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.width, height: img.height });
    };
    img.onerror = () => {
      // デフォルト値を返す（フルHD）
      resolve({ width: 1920, height: 1080 });
    };
    img.src = dataUrl;
  });
}

/**
 * 現在のタイムスタンプを取得
 * @returns {string} YYYYMMDDHHmmss形式のタイムスタンプ
 */
function getTimestamp() {
  const now = new Date();
  return now.getFullYear().toString() +
    (now.getMonth() + 1).toString().padStart(2, '0') +
    now.getDate().toString().padStart(2, '0') +
    now.getHours().toString().padStart(2, '0') +
    now.getMinutes().toString().padStart(2, '0') +
    now.getSeconds().toString().padStart(2, '0');
}

// ========================================
// バックグラウンドからのメッセージ受信
// ========================================

/**
 * バックグラウンドスクリプトからのメッセージを処理
 * - ページカウントの更新通知を受信
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'updatePageCount') {
    pageCountEl.textContent = message.count;
  } else if (message.action === 'captureError') {
    updateUI(false, message.count || 0);
    alert('キャプチャ中にエラーが発生しました: ' + message.error);
  }
});

// ========================================
// 初期化
// ========================================
document.addEventListener('DOMContentLoaded', () => {
  // ポップアップ表示時に現在の状態を同期
  syncStatus();
});
