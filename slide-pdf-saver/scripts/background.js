/**
 * Slide & E-book to PDF Saver - Background Script (Service Worker)
 * 
 * バックグラウンド処理を担当
 * - スクリーンショットの取得
 * - PDF生成とダウンロード
 */

// ========================================
// メッセージハンドラー
// ========================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    (async () => {
        try {
            switch (message.action) {
                case 'captureVisible':
                    // 現在表示中のタブをキャプチャ
                    const imageData = await captureVisibleTab();
                    sendResponse({ success: true, imageData: imageData });
                    break;

                case 'generatePDF':
                    // PDF生成（コンテンツスクリプトから画像を受け取る）
                    await generateAndDownloadPDF(message.images);
                    sendResponse({ success: true });
                    break;

                default:
                    sendResponse({ success: false, error: '不明なアクション' });
            }
        } catch (error) {
            console.error('メッセージ処理エラー:', error);
            sendResponse({ success: false, error: error.message });
        }
    })();

    return true;
});

// ========================================
// 拡張機能アイコンクリック時の処理
// ========================================

chrome.action.onClicked.addListener(async (tab) => {
    try {
        // コンテンツスクリプトを注入してパネルを表示
        await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ['scripts/content.js']
        });

        // パネル表示を指示
        await chrome.tabs.sendMessage(tab.id, { action: 'showPanel' });
    } catch (error) {
        console.error('コンテンツスクリプト注入エラー:', error);
        // chrome:// や edge:// などの特殊ページではエラーになる
        // その場合はポップアップを表示
    }
});

// ========================================
// スクリーンショット取得
// ========================================

async function captureVisibleTab() {
    try {
        const dataUrl = await chrome.tabs.captureVisibleTab(null, {
            format: 'png',
            quality: 100
        });
        return dataUrl;
    } catch (error) {
        console.error('スクリーンショット取得エラー:', error);
        throw error;
    }
}

// ========================================
// PDF生成（Offscreen Documentを使用）
// ========================================

async function generateAndDownloadPDF(images) {
    if (!images || images.length === 0) {
        throw new Error('画像がありません');
    }

    console.log('PDF生成開始:', images.length, 'ページ');

    // Offscreen documentを作成してPDF生成を実行
    try {
        // 既存のoffscreen documentがあれば閉じる
        try {
            await chrome.offscreen.closeDocument();
        } catch (e) {
            // 存在しない場合は無視
        }

        // Offscreen documentを作成
        await chrome.offscreen.createDocument({
            url: 'offscreen/offscreen.html',
            reasons: ['DOM_PARSER'],
            justification: 'PDF生成のためにjsPDFを使用'
        });

        // Offscreen documentにPDF生成を依頼
        const response = await chrome.runtime.sendMessage({
            target: 'offscreen',
            action: 'generatePDF',
            images: images
        });

        if (response && response.pdfDataUrl) {
            // PDFをダウンロード
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            await chrome.downloads.download({
                url: response.pdfDataUrl,
                filename: `captured_${timestamp}.pdf`,
                saveAs: true
            });
        }

        // Offscreen documentを閉じる
        await chrome.offscreen.closeDocument();

        console.log('PDF生成完了');
    } catch (error) {
        console.error('PDF生成エラー:', error);
        throw error;
    }
}

// ========================================
// 初期化
// ========================================

console.log('Slide & E-book to PDF Saver: Background script loaded');
