/**
 * Offscreen Document - PDF生成処理
 * 
 * Service Worker内ではjsPDFが使用できないため、
 * Offscreen Documentを使用してPDF生成を行う
 */

// メッセージリスナー
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.target !== 'offscreen') return;

    if (message.action === 'generatePDF') {
        generatePDF(message.images)
            .then(pdfDataUrl => {
                sendResponse({ success: true, pdfDataUrl: pdfDataUrl });
            })
            .catch(error => {
                sendResponse({ success: false, error: error.message });
            });
        return true; // 非同期レスポンス
    }
});

/**
 * 画像配列からPDFを生成する
 * @param {string[]} images - Base64形式の画像データ配列
 * @returns {Promise<string>} PDF DataURL
 */
async function generatePDF(images) {
    console.log('Offscreen: PDF生成開始', images.length, 'ページ');

    if (typeof jspdf === 'undefined') {
        throw new Error('jsPDFが読み込まれていません');
    }

    const { jsPDF } = jspdf;

    // 最初の画像のサイズを取得
    const firstSize = await getImageSize(images[0]);

    // PDFを作成
    const pdf = new jsPDF({
        orientation: firstSize.width > firstSize.height ? 'landscape' : 'portrait',
        unit: 'px',
        format: [firstSize.width, firstSize.height]
    });

    // 各画像をPDFに追加
    for (let i = 0; i < images.length; i++) {
        console.log('Offscreen: ページ追加', i + 1, '/', images.length);

        if (i > 0) {
            const size = await getImageSize(images[i]);
            pdf.addPage([size.width, size.height], size.width > size.height ? 'landscape' : 'portrait');
        }

        const size = await getImageSize(images[i]);
        pdf.addImage(images[i], 'PNG', 0, 0, size.width, size.height);
    }

    // PDFをDataURLとして出力
    const pdfDataUrl = pdf.output('dataurlstring');
    console.log('Offscreen: PDF生成完了');

    return pdfDataUrl;
}

/**
 * 画像のサイズを取得
 * @param {string} dataUrl - 画像のDataURL
 * @returns {Promise<{width: number, height: number}>}
 */
function getImageSize(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            resolve({ width: img.width, height: img.height });
        };
        img.onerror = () => {
            resolve({ width: 1920, height: 1080 }); // デフォルト
        };
        img.src = dataUrl;
    });
}

console.log('Offscreen document loaded');
