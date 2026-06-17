// 数据管理
const DB_NAME = 'homework_db';
const DB_STORE = 'homeworks';
let homeworkList = [];
let currentFilter = '';
let searchKeyword = '';
let currentHomeworkId = null;
let pastedImages = [];
let folderFiles = [];
let db = null;
let selectMode = false;
let selectedIds = new Set();

// 初始化
document.addEventListener('DOMContentLoaded', async () => {
    await initDB();
    await migrateFromLocalStorage();
    await loadData();
    await initReviewDB();
    await loadReviewData();
    await initDaily();
    renderList();
    updateStats();
    setupEventListeners();
    setupPasteArea();
    setupDropZone();
    setupAddFilesInput();
    // 统一设置文件输入接受类型
    document.getElementById('fab-file-input')?.setAttribute('accept', FILE_INPUT_ACCEPT);
    document.getElementById('addfiles-input')?.setAttribute('accept', FILE_INPUT_ACCEPT);
    document.getElementById('file-input')?.setAttribute('accept', '.txt,.html,.htm,.json,' + FILE_INPUT_ACCEPT);
    // 播放列表初始化
    setupPlaylistControls();
    await initPlaylistDB();
    renderPlaylist();
    // 百度网盘状态检查
    setTimeout(() => baiduCheckStatus(), 1000);
    // 每日打卡 & 自动复习
    const lastReviewDate = localStorage.getItem('last_auto_review_date');
    const today = getLocalDateStr();
    if (lastReviewDate !== today) {
        dailyAutoAddReview();
        localStorage.setItem('last_auto_review_date', today);
    }
    // 默认显示每日打卡页
    switchPage('daily');
});

// IndexedDB 初始化
function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains(DB_STORE)) {
                database.createObjectStore(DB_STORE, { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => {
            db = e.target.result;
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

// IndexedDB 读取
function loadFromDB() {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
    });
}

// 数据验证：确保item结构完整
function validateHomeworkItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (!item.id) item.id = generateId();
    if (!item.title) item.title = '未命名作业';
    if (!Array.isArray(item.images)) item.images = [];
    if (!Array.isArray(item.pdfs)) item.pdfs = [];
    if (!Array.isArray(item.audios)) item.audios = [];
    if (!Array.isArray(item.videos)) item.videos = [];
    if (typeof item.done !== 'boolean') item.done = false;
    if (!item.createdAt) item.createdAt = new Date().toISOString();
    return true;
}

// IndexedDB 写入单条
function saveToDB(item) {
    validateHomeworkItem(item);
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        const request = store.put(item);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// IndexedDB 删除单条
function deleteFromDB(id) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

function clearDB() {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// 迁移 localStorage 数据到 IndexedDB
async function migrateFromLocalStorage() {
    const oldData = localStorage.getItem('homework_data');
    if (!oldData) return;
    try {
        const items = JSON.parse(oldData);
        if (Array.isArray(items) && items.length > 0) {
            for (const item of items) {
                await saveToDB(item);
            }
            localStorage.removeItem('homework_data');
        }
    } catch (e) {
        console.error('迁移旧数据失败:', e);
    }
}

// 事件监听
function setupEventListeners() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => switchPage(btn.dataset.page));
    });

    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.dataset.filter === 'review') {
                openReviewList();
                return;
            }
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentFilter = btn.dataset.filter;
            renderList();
        });
    });

    document.getElementById('file-input').addEventListener('change', (e) => {
        folderFiles = Array.from(e.target.files);
        handleFiles(folderFiles);
    });
    
    document.getElementById('folder-input').addEventListener('change', (e) => {
        folderFiles = Array.from(e.target.files);
        handleFiles(folderFiles, true);
    });
    
    document.getElementById('pdf-input').addEventListener('change', (e) => {
        importPDFFromFiles(Array.from(e.target.files));
        e.target.value = '';
    });
}

// 页面切换
function switchPage(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(`page-${page}`).classList.add('active');
    document.querySelector(`.nav-btn[data-page="${page}"]`).classList.add('active');
    if (page === 'home') {
        renderList();
        updateStats();
    } else if (page === 'daily') {
        renderDaily();
    } else if (page === 'review') {
        renderReviewList();
    } else if (page === 'playlist') {
        renderPlaylist();
    }
}

// 统计
function updateStats() {
    const total = homeworkList.length;
    const done = homeworkList.filter(i => i.done).length;
    const pending = total - done;
    const rate = total > 0 ? Math.round(done / total * 100) : 0;
    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-done').textContent = done;
    document.getElementById('stat-pending').textContent = pending;
    document.getElementById('stat-rate').textContent = rate + '%';
}

// 渲染列表
function renderList() {
    const container = document.getElementById('homework-list');
    let list = [...homeworkList];

    // 统计每个筛选条件下的作业数量
    const counts = {
        all: homeworkList.length,
        pending: homeworkList.filter(i => !i.done).length,
        done: homeworkList.filter(i => i.done).length,
        image: homeworkList.filter(i => i.category === 'image' || (!i.category && i.images && i.images.length > 0)).length,
        pdf: homeworkList.filter(i => i.category === 'pdf' || (!i.category && i.pdfs && i.pdfs.length > 0)).length,
        audio: homeworkList.filter(i => i.category === 'audio' || (!i.category && i.audios && i.audios.length > 0)).length,
        video: homeworkList.filter(i => i.category === 'video' || (!i.category && i.videos && i.videos.length > 0)).length,
        poetry: homeworkList.filter(i => i.category === 'poetry').length,
        review: homeworkList.filter(i => i.review).length
    };

    // 更新筛选按钮显示数量
    document.querySelectorAll('.filter-btn').forEach(btn => {
        const filter = btn.dataset.filter;
        if (filter === 'review' || filter === '') {
            const baseText = btn.dataset.filter === '' ? '全部' : '  复习';
            const key = filter === '' ? 'all' : 'review';
            btn.textContent = `${baseText}(${counts[key]})`;
        } else if (counts[filter] !== undefined) {
            const baseText = btn.textContent.replace(/\(\d+\)/, '');
            btn.textContent = `${baseText}(${counts[filter]})`;
        }
    });

    if (currentFilter) {
        list = list.filter(item => {
            if (currentFilter === '') return true;
            if (currentFilter === 'pending') return !item.done;
            if (currentFilter === 'done') return item.done;
            if (item.category) {
                return item.category === currentFilter;
            }
            if (currentFilter === 'image') return item.images && item.images.length > 0;
            if (currentFilter === 'pdf') return item.pdfs && item.pdfs.length > 0;
            if (currentFilter === 'audio') return item.audios && item.audios.length > 0;
            if (currentFilter === 'video') return item.videos && item.videos.length > 0;
            return false;
        });
    }

    // 搜索关键词过滤
    if (searchKeyword) {
        const keyword = searchKeyword.toLowerCase();
        list = list.filter(item => {
            const title = (item.title || '').toLowerCase();
            const teacher = (item.teacher || '').toLowerCase();
            const notes = (item.notes || '').toLowerCase();
            return title.includes(keyword) || teacher.includes(keyword) || notes.includes(keyword);
        });
    }

    // 绘本按名称中的数字排序，其他按创建时间排序
    if (currentFilter === 'pdf') {
        list.sort((a, b) => {
            const numA = parseInt((a.title || '').match(/\d+/)?.[0] || '0', 10);
            const numB = parseInt((b.title || '').match(/\d+/)?.[0] || '0', 10);
            if (numA !== numB) return numA - numB;
            return (a.title || '').localeCompare(b.title || '', 'zh-CN');
        });
    } else {
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    if (list.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon"> </div>
                <p>暂无作业</p>
                <p style="font-size: 12px; margin-top: 8px;">点击右下角 + 添加</p>
            </div>
        `;
        return;
    }

    container.innerHTML = list.map(item => {
        const isOverdue = item.deadline && !item.done && new Date(item.deadline) < new Date();
        const statusClass = item.done ? 'done' : (isOverdue ? 'overdue' : 'pending');
        const statusText = item.done ? '已完成' : (isOverdue ? '已逾期' : '待完成');
        const deadline = item.deadline ? formatDate(item.deadline) : '';

        let imagesHtml = '';
        if (item.images && item.images.length > 0) {
            imagesHtml = `
                <div class="homework-images">
                    ${item.images.slice(0, 5).map((img, idx) => {
                        if (isBaiduRef(img)) {
                            return `<div class="image-wrapper baidu-ref" style="display:flex;align-items:center;justify-content:center;background:#f0f0f0;min-width:80px;min-height:80px;border-radius:8px;cursor:pointer" onclick="baiduLazyLoadAndShow('${item.id}','image',${idx})">
                                <span style="font-size:24px">☁️</span>
                                <span style="font-size:11px;color:#86868b;position:absolute;bottom:4px">点击加载</span>
                            </div>`;
                        }
                        const imgSrc = img.data || img;
                        return `<div class="image-wrapper">
                            <img src="${imgSrc}" alt="图片 ${idx + 1}" onclick="viewImage(${homeworkList.indexOf(item)}, ${idx})">
                            <button class="image-rotate-btn" onclick="event.stopPropagation(); rotateImage('${item.id}', ${idx}, 90)" title="旋转">↻</button>
                        </div>`;
                    }).join('')}
                    ${item.images.length > 5 ? `<span class="preview-count">+${item.images.length - 5}</span>` : ''}
                </div>
            `;
        }

        let pdfsHtml = '';
        if (item.pdfs && item.pdfs.length > 0) {
            pdfsHtml = `
                <div class="homework-pdfs">
                    ${item.pdfs.map((pdf, idx) => {
                        const pdfName = typeof pdf === 'string' ? pdf : pdf.name;
                        if (isBaiduRef(pdf)) {
                            return `<div class="pdf-badge baidu-ref" style="background:#f0f0f0;color:#86868b;cursor:pointer" onclick="baiduLazyLoadAndShow('${item.id}','pdf',${idx})">☁️ (点击加载)</div>`;
                        }
                        return `<div class="pdf-badge" onclick="viewPdf(${homeworkList.indexOf(item)}, ${idx})">  </div>`;
                    }).join('')}
                </div>
            `;
        }

        let audiosHtml = '';
        if (item.audios && item.audios.length > 0) {
            audiosHtml = `
                <div class="homework-audios">
                    ${item.audios.map((audio, idx) => {
                        const audioName = typeof audio === 'string' ? audio : audio.name;
                        if (isBaiduRef(audio)) {
                            return `<div class="audio-item baidu-ref" style="background:#f0f0f0;padding:10px;border-radius:8px;cursor:pointer" onclick="baiduLazyLoadAndShow('${item.id}','audio',${idx})">
                                <span class="audio-name">☁️ </span>
                                <span style="font-size:12px;color:#86868b">点击加载</span>
                            </div>`;
                        }
                        const audioData = typeof audio === 'object' ? audio.data : null;
                        if (audioData) {
                            return `<div class="audio-item"><audio controls src="${audioData}"></audio></div>`;
                        }
                        return `<div class="audio-badge">  </div>`;
                    }).join('')}
                </div>
            `;
        }

        let videosHtml = '';
        if (item.videos && item.videos.length > 0) {
            videosHtml = `
                <div class="homework-videos">
                    ${item.videos.map((video, idx) => {
                        const videoName = typeof video === 'string' ? video : video.name;
                        if (isBaiduRef(video)) {
                            return `<div class="video-item baidu-ref" style="background:#f0f0f0;padding:10px;border-radius:8px;cursor:pointer;text-align:center" onclick="baiduLazyLoadAndShow('${item.id}','video',${idx})">
                                <span style="font-size:32px">☁️</span>
                                <div style="font-size:12px;color:#86868b">点击加载</div>
                            </div>`;
                        }
                        const videoData = typeof video === 'object' ? video.data : null;
                        if (videoData) {
                            return `<div class="video-item"><video controls src="${videoData}" style="max-width:100%;border-radius:6px;"></video></div>`;
                        }
                        return `<div class="video-badge">  </div>`;
                    }).join('')}
                </div>
            `;
        }

        const typeIcons = [];
        if (item.images && item.images.length > 0) typeIcons.push('<span class="type-icon type-image" title="含图片"> </span>');
        if (item.pdfs && item.pdfs.length > 0) typeIcons.push('<span class="type-icon type-pdf" title="含PDF"> </span>');
        if (item.audios && item.audios.length > 0) typeIcons.push('<span class="type-icon type-audio" title="含音频"> </span>');
        if (item.videos && item.videos.length > 0) typeIcons.push('<span class="type-icon type-video" title="含视频"> </span>');

        const idx = homeworkList.indexOf(item);
        return `
            <div class="homework-card ${statusClass}" data-id="${item.id}">
                <div class="card-header">
                    <div class="card-title-row">
                        <span class="card-title" onclick="editTitle('${item.id}')">${item.title}</span>
                        <div class="card-title-right">
                            ${typeIcons.join('')}
                            <span class="status-badge ${statusClass}">${statusText}</span>
                        </div>
                    </div>
                    <div class="card-meta">
                        ${item.teacher ? `<span>  ${item.teacher}</span>` : ''}
                        ${deadline ? `<span>  ${deadline}</span>` : ''}
                    </div>
                </div>
                <div class="card-body">
                    ${imagesHtml}
                    ${pdfsHtml}
                    ${audiosHtml}
                    ${videosHtml}
                    ${item.notes ? `<div class="card-notes">${item.notes}</div>` : ''}
                </div>
                <div class="card-actions">
                    <button class="btn btn-outline btn-sm" onclick="openCheckin('${item.id}')">打卡</button>
                    <button class="btn btn-outline btn-sm" onclick="openAddFilesModal('${item.id}')">添加作业</button>
                    <button class="btn btn-outline btn-sm" onclick="openMoveModal('${item.id}')">移动</button>
                    ${(item.audios && item.audios.length > 0) ? `<button class="btn btn-outline btn-sm" onclick="addToPlaylist('${item.id}')">  播放列表</button>` : ''}
                    ${item.done ? `<button class="btn btn-outline btn-sm" onclick="undoCheckin('${item.id}')">撤销打卡</button>` : ''}
                    <button class="btn btn-danger btn-sm" onclick="deleteHomework('${item.id}')">删除</button>
                </div>
            </div>
        `;
    }).join('');
}

// HTML转义
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// 文件扩展名常量
const IMAGE_EXTS = ['jpg','jpeg','png','gif','bmp','webp'];
const PDF_EXTS = ['pdf'];
const AUDIO_EXTS = ['mp3','wav','m4a','aac','ogg','wma'];
const VIDEO_EXTS = ['mp4','avi','mov','mkv','webm'];
const ALL_MEDIA_EXTS = [...IMAGE_EXTS, ...PDF_EXTS, ...AUDIO_EXTS, ...VIDEO_EXTS];
const FILE_INPUT_ACCEPT = IMAGE_EXTS.map(e => '.'+e).concat(PDF_EXTS.map(e => '.'+e), AUDIO_EXTS.map(e => '.'+e), VIDEO_EXTS.map(e => '.'+e)).join(',');

function getExt(name) {
    return (name.split('.').pop() || '').toLowerCase();
}

function isImage(ext) { return IMAGE_EXTS.includes(ext); }
function isAudio(ext) { return AUDIO_EXTS.includes(ext); }
function isVideo(ext) { return VIDEO_EXTS.includes(ext); }
function isPDF(ext) { return PDF_EXTS.includes(ext); }
function isMedia(ext) { return ALL_MEDIA_EXTS.includes(ext); }

// 日期格式化
function formatDate(dateStr) {
    const d = new Date(dateStr);
    return `${d.getMonth()+1}月${d.getDate()}日`;
}

// Toast 提示
function showToast(msg) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 10);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 2000);
}

// 弹窗控制
function openModal(name) {
    document.getElementById(`modal-${name}`).classList.add('show');
}

function closeModal(name) {
    document.getElementById(`modal-${name}`).classList.remove('show');
}

// 文件指纹
function getFileFingerprint(base64) {
    if (!base64 || typeof base64 !== 'string') return '';
    return base64.substring(0, 200);
}

function isFileDuplicate(base64, batchFingerprints) {
    if (!base64) return false;
    const fp = getFileFingerprint(base64);
    if (!fp) return false;
    if (batchFingerprints.has(fp)) return true;
    return homeworkList.some(h => {
        if (h.images && h.images.some(img => getFileFingerprint(img) === fp)) return true;
        if (h.pdfs && h.pdfs.some(p => typeof p === 'object' && getFileFingerprint(p.data) === fp)) return true;
        if (h.audios && h.audios.some(a => typeof a === 'object' && getFileFingerprint(a.data) === fp)) return true;
        if (h.videos && h.videos.some(v => typeof v === 'object' && getFileFingerprint(v.data) === fp)) return true;
        return false;
    });
}

// 读取文件为base64
function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

// 压缩图片
function compressImage(base64, maxWidth, quality) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            let w = img.width, h = img.height;
            if (w > maxWidth) { h = h * maxWidth / w; w = maxWidth; }
            canvas.width = w;
            canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = base64;
    });
}

// 生成ID
function generateId() {
    return 'hw_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
}

// 数据操作
async function loadData() {
    homeworkList = await loadFromDB();
}

// FAB菜单
function toggleFabMenu() {
    const menu = document.getElementById('fab-menu');
    menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
}

document.addEventListener('click', (e) => {
    const menu = document.getElementById('fab-menu');
    const fab = document.querySelector('.fab');
    if (menu && !menu.contains(e.target) && !fab.contains(e.target)) {
        menu.style.display = 'none';
    }
});

// FAB按钮文件选择处理
async function handleFabFileSelect(event) {
    const files = Array.from(event.target.files);
    if (files.length === 0) return;
    const now = new Date();
    const title = `作业 ${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
    const item = {
        id: generateId(),
        title: title,
        teacher: '',
        deadline: null,
        notes: '',
        images: [],
        pdfs: [],
        audios: [],
        videos: [],
        category: '',
        done: false,
        createdAt: now.toISOString(),
        checkinAt: null
    };
    let addedCount = 0;
    const batchFingerprints = new Set();
    for (const file of files) {
        const ext = getExt(file.name);
        try {
            const base64 = await readFileAsBase64(file);
            if (isFileDuplicate(base64, batchFingerprints)) continue;
            batchFingerprints.add(getFileFingerprint(base64));
            if (isImage(ext)) {
                const compressed = await compressImage(base64, 800, 0.7);
                item.images.push(compressed);
            } else if (isPDF(ext)) {
                item.pdfs.push({ name: file.name, data: base64 });
            } else if (isAudio(ext)) {
                item.audios.push({ name: file.name, data: base64 });
            } else if (isVideo(ext)) {
                item.videos.push({ name: file.name, data: base64 });
            }
            addedCount++;
        } catch (err) {
            console.error('读取文件失败:', file.name, err);
        }
    }
    if (addedCount === 0) {
        showToast('没有添加任何文件');
        return;
    }
    homeworkList.push(item);
    await saveToDB(item);
    renderList();
    updateStats();
    showToast(`已创建作业，添加 ${addedCount} 个文件`);
    event.target.value = '';
}

// FFmpeg.wasm 音频提取
let ffmpegLoaded = false;
let ffmpegInstance = null;

async function loadFFmpeg(onProgress) {
    if (ffmpegLoaded && ffmpegInstance) return ffmpegInstance;
    
    if (onProgress) onProgress('正在加载 FFmpeg...');
    
    try {
        // 动态加载 FFmpeg.wasm
        if (!window.FFmpeg) {
            await loadScript('https://unpkg.com/@ffmpeg/ffmpeg@0.12.7/dist/umd/ffmpeg.js');
        }
        if (!window.FFmpegUtil) {
            await loadScript('https://unpkg.com/@ffmpeg/util@0.12.1/dist/umd/util.js');
        }
        
        const { FFmpeg } = window.FFmpeg;
        const { fetchFile, toBlobURL } = window.FFmpegUtil;
        
        const ff = new FFmpeg();
        
        ff.on('log', ({ message }) => {
            console.log('[FFmpeg]', message);
        });
        
        ff.on('progress', ({ progress, time }) => {
            if (onProgress && progress >= 0) {
                onProgress(`提取进度: ${Math.round(progress * 100)}%`);
            }
        });
        
        if (onProgress) onProgress('正在下载 FFmpeg 核心...');
        
        const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.4/dist/umd';
        await ff.load({
            coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
            wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
        });
        
        ffmpegInstance = ff;
        ffmpegLoaded = true;
        if (onProgress) onProgress('FFmpeg 加载完成');
        return ff;
    } catch (e) {
        console.error('FFmpeg 加载失败:', e);
        throw new Error('FFmpeg 加载失败: ' + e.message);
    }
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        if (document.querySelector(`script[src="${src}"]`)) {
            resolve();
            return;
        }
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => reject(new Error('加载脚本失败: ' + src));
        document.head.appendChild(script);
    });
}

// 使用FFmpeg从视频提取音频（优先方案）
async function extractAudioWithFFmpeg(videoFile, onProgress) {
    const ff = await loadFFmpeg(onProgress);
    const { fetchFile } = window.FFmpegUtil;
    
    const inputName = 'input.' + (videoFile.name.split('.').pop() || 'mp4');
    const outputName = 'output.wav';
    
    if (onProgress) onProgress('正在写入视频数据...');
    await ff.writeFile(inputName, await fetchFile(videoFile));
    
    if (onProgress) onProgress('正在提取音频轨...');
    await ff.exec(['-i', inputName, '-vn', '-acodec', 'pcm_s16le', '-ar', '44100', '-ac', '2', outputName]);
    
    if (onProgress) onProgress('正在读取音频数据...');
    const data = await ff.readFile(outputName);
    
    // 清理
    await ff.deleteFile(inputName);
    await ff.deleteFile(outputName);
    
    const blob = new Blob([data.buffer], { type: 'audio/wav' });
    
    // 解码获取 AudioBuffer
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    audioCtx.close();
    
    return { blob, audioBuffer, duration: audioBuffer.duration };
}

// 使用Web Audio API直接从视频提取音频（备用方案）
async function extractAudioFromVideo(videoFile, onProgress) {
    // 优先尝试 FFmpeg.wasm
    try {
        return await extractAudioWithFFmpeg(videoFile, onProgress);
    } catch (e) {
        console.warn('FFmpeg提取失败，切换到Web Audio API:', e);
        if (onProgress) onProgress('FFmpeg不可用，使用备用方案...');
    }
    
    // 备用方案：Web Audio API
    try {
        if (onProgress) onProgress('正在读取视频文件...');
        const arrayBuffer = await videoFile.arrayBuffer();
        if (onProgress) onProgress('正在解码音频...');
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
        audioCtx.close();
        if (audioBuffer.duration > 0) {
            if (onProgress) onProgress('正在编码 WAV...');
            const wavBlob = audioBufferToWav(audioBuffer);
            return { blob: wavBlob, audioBuffer, duration: audioBuffer.duration };
        }
    } catch (e) {
        console.warn('decodeAudioData失败:', e);
    }
    
    // 最后尝试 captureStream
    if (typeof HTMLVideoElement.prototype.captureStream === 'function' || typeof HTMLVideoElement.prototype.mozCaptureStream === 'function') {
        try {
            return await extractAudioViaStream(videoFile, onProgress);
        } catch (e) {
            console.warn('流式提取失败:', e);
        }
    }
    
    throw new Error('所有音频提取方式均失败，请使用 Chrome 浏览器');
}

function getVideoDuration(file) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            resolve(video.duration);
            URL.revokeObjectURL(video.src);
        };
        video.onerror = () => {
            resolve(null);
            URL.revokeObjectURL(video.src);
        };
        video.src = URL.createObjectURL(file);
    });
}

async function extractAudioViaStream(videoFile, onProgress) {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.muted = true;
        video.preload = 'auto';
        video.playsInline = true;
        const url = URL.createObjectURL(videoFile);
        video.src = url;
        video.onloadedmetadata = async () => {
            const duration = video.duration;
            if (onProgress) onProgress(`音频时长: ${formatTime(duration)}，正在实时提取...`);
            let stream;
            try {
                if (typeof video.captureStream === 'function') {
                    stream = video.captureStream();
                } else if (typeof video.mozCaptureStream === 'function') {
                    stream = video.mozCaptureStream();
                } else {
                    URL.revokeObjectURL(url);
                    reject(new Error('当前浏览器不支持 captureStream，请使用 Chrome'));
                    return;
                }
            } catch (e) {
                URL.revokeObjectURL(url);
                reject(new Error('无法捕获视频流: ' + e.message));
                return;
            }
            const audioTracks = stream.getAudioTracks();
            if (audioTracks.length === 0) {
                URL.revokeObjectURL(url);
                reject(new Error('视频中没有音频轨道'));
                return;
            }
            const audioStream = new MediaStream(audioTracks);
            let mimeType = '';
            if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
                mimeType = 'audio/webm;codecs=opus';
            } else if (MediaRecorder.isTypeSupported('audio/webm')) {
                mimeType = 'audio/webm';
            } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
                mimeType = 'audio/mp4';
            } else if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
                mimeType = 'audio/ogg;codecs=opus';
            }
            let recorder;
            try {
                recorder = mimeType ? new MediaRecorder(audioStream, { mimeType }) : new MediaRecorder(audioStream);
            } catch (e) {
                URL.revokeObjectURL(url);
                reject(new Error('无法创建音频录制器: ' + e.message));
                return;
            }
            const chunks = [];
            recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
            recorder.onstop = () => {
                const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
                URL.revokeObjectURL(url);
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                blob.arrayBuffer().then(ab => {
                    audioCtx.decodeAudioData(ab).then(audioBuffer => {
                        audioCtx.close();
                        resolve({ blob, audioBuffer, duration: audioBuffer.duration });
                    }).catch(() => {
                        audioCtx.close();
                        resolve({ blob, audioBuffer: null, duration });
                    });
                });
            };
            recorder.start();
            try {
                await video.play();
            } catch (playErr) {
                URL.revokeObjectURL(url);
                reject(new Error('视频播放被浏览器阻止，请确保页面已获得用户交互权限'));
                return;
            }
            const progressInterval = setInterval(() => {
                if (onProgress) onProgress(`提取进度: ${formatTime(video.currentTime)} / ${formatTime(duration)}`);
            }, 1000);
            video.onended = () => {
                clearInterval(progressInterval);
                setTimeout(() => recorder.stop(), 200);
            };
        };
        video.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('无法加载视频文件'));
        };
    });
}

// AudioBuffer 转 WAV
function audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const format = 1;
    const bitDepth = 16;
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numChannels * bytesPerSample;
    const dataLength = buffer.length * blockAlign;
    const headerLength = 44;
    const totalLength = headerLength + dataLength;
    const arrayBuffer = new ArrayBuffer(totalLength);
    const view = new DataView(arrayBuffer);
    writeString(view, 0, 'RIFF');
    view.setUint32(4, totalLength - 8, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(view, 36, 'data');
    view.setUint32(40, dataLength, true);
    const channels = [];
    for (let i = 0; i < numChannels; i++) {
        channels.push(buffer.getChannelData(i));
    }
    let offset = 44;
    for (let i = 0; i < buffer.length; i++) {
        for (let ch = 0; ch < numChannels; ch++) {
            const sample = Math.max(-1, Math.min(1, channels[ch][i]));
            view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
            offset += 2;
        }
    }
    return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
    }
}

// 裁剪AudioBuffer
function trimAudioBuffer(buffer, startTime, endTime) {
    const sampleRate = buffer.sampleRate;
    const startSample = Math.floor(startTime * sampleRate);
    const endSample = Math.floor(endTime * sampleRate);
    const length = endSample - startSample;
    if (length <= 0) return buffer;
    const newBuffer = new AudioBuffer({
        numberOfChannels: buffer.numberOfChannels,
        length: length,
        sampleRate: sampleRate
    });
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const sourceData = buffer.getChannelData(ch);
        const targetData = newBuffer.getChannelData(ch);
        for (let i = 0; i < length; i++) {
            targetData[i] = sourceData[startSample + i];
        }
    }
    return newBuffer;
}

function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

function parseTime(str) {
    const parts = str.split(':');
    if (parts.length === 2) {
        return parseInt(parts[0]) * 60 + parseFloat(parts[1]);
    }
    return parseFloat(str) || 0;
}

// 音频提取弹窗
let audioExtractSource = 'fab';
let audioExtractFile = null;
let audioExtractBlobUrl = null;
let audioExtractBuffer = null;
let audioExtractDuration = 0;
let trimStartTime = 0;
let trimEndTime = 0;
let isTrimmed = false;

function openAudioExtractModal(source) {
    audioExtractSource = source || 'fab';
    audioExtractFile = null;
    audioExtractBlobUrl = null;
    audioExtractBuffer = null;
    audioExtractDuration = 0;
    trimStartTime = 0;
    trimEndTime = 0;
    isTrimmed = false;
    document.getElementById('audio-extract-input').value = '';
    document.getElementById('audio-extract-info').style.display = 'none';
    document.getElementById('audio-extract-progress').style.display = 'none';
    document.getElementById('audio-extract-preview').style.display = 'none';
    document.getElementById('audio-trim-section').style.display = 'none';
    const btn = document.getElementById('audio-extract-btn');
    btn.disabled = true;
    btn.textContent = '提取音频';
    btn.onclick = startAudioExtract;
    document.getElementById('audio-extract-select-btn').disabled = false;
    document.getElementById('fab-menu').style.display = 'none';
    openModal('audio-extract');
}

function closeAudioExtractModal() {
    if (audioExtractBlobUrl) {
        URL.revokeObjectURL(audioExtractBlobUrl);
        audioExtractBlobUrl = null;
    }
    audioExtractBuffer = null;
    audioExtractDuration = 0;
    trimStartTime = 0;
    trimEndTime = 0;
    isTrimmed = false;
    closeModal('audio-extract');
}

function handleAudioExtractFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    audioExtractFile = file;
    const sizeMB = (file.size / 1024 / 1024).toFixed(1);
    document.getElementById('audio-extract-filename').textContent = file.name;
    document.getElementById('audio-extract-filesize').textContent = `${sizeMB} MB`;
    document.getElementById('audio-extract-info').style.display = 'block';
    document.getElementById('audio-extract-btn').disabled = false;
    document.getElementById('audio-extract-progress').style.display = 'none';
    document.getElementById('audio-extract-preview').style.display = 'none';
}

async function startAudioExtract() {
    if (!audioExtractFile) return;
    const btn = document.getElementById('audio-extract-btn');
    const selectBtn = document.getElementById('audio-extract-select-btn');
    btn.disabled = true;
    selectBtn.disabled = true;
    btn.textContent = '提取中...';
    document.getElementById('audio-extract-progress').style.display = 'block';
    document.getElementById('audio-extract-progress-fill').style.width = '0%';
    document.getElementById('audio-extract-progress-text').textContent = '准备中...';
    try {
        const result = await extractAudioFromVideo(audioExtractFile, (msg) => {
            document.getElementById('audio-extract-progress-text').textContent = msg;
        });
        audioExtractBuffer = result.audioBuffer;
        audioExtractBlobUrl = URL.createObjectURL(result.blob);
        const sizeMB = (result.blob.size / 1024 / 1024).toFixed(1);
        document.getElementById('audio-extract-player').src = audioExtractBlobUrl;
        document.getElementById('audio-extract-result-info').textContent = `提取完成，音频大小: ${sizeMB} MB，时长: ${formatTime(result.duration)}`;
        document.getElementById('audio-extract-preview').style.display = 'block';
        document.getElementById('audio-extract-progress-fill').style.width = '100%';
        document.getElementById('audio-extract-progress-text').textContent = '提取完成';
        initTrimControls(result.duration);
        if (!result.audioBuffer) {
            document.getElementById('audio-trim-section').style.display = 'none';
        }
        btn.textContent = '保存到作业';
        btn.disabled = false;
        btn.onclick = saveExtractedAudio;
    } catch (err) {
        console.error('音频提取失败:', err);
        document.getElementById('audio-extract-progress-text').textContent = '提取失败: ' + err.message;
        document.getElementById('audio-extract-progress-fill').style.width = '0%';
        btn.textContent = '重试';
        btn.disabled = false;
        btn.onclick = startAudioExtract;
        selectBtn.disabled = false;
    }
}

async function saveExtractedAudio() {
    if (!audioExtractBuffer && !audioExtractBlobUrl) return;
    const btn = document.getElementById('audio-extract-btn');
    btn.disabled = true;
    btn.textContent = '保存中...';
    try {
        let wavBlob;
        if (audioExtractBuffer) {
            const trimmed = trimAudioBuffer(audioExtractBuffer, trimStartTime, trimEndTime);
            wavBlob = audioBufferToWav(trimmed);
        } else {
            const response = await fetch(audioExtractBlobUrl);
            wavBlob = await response.blob();
        }
        const reader = new FileReader();
        const base64 = await new Promise((resolve, reject) => {
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(wavBlob);
        });
        const baseName = audioExtractFile.name.replace(/\.[^.]+$/, '');
        const audioObj = { name: baseName + '.wav', data: base64 };
        if (audioExtractSource === 'addfiles' && typeof currentAddFilesId !== 'undefined' && currentAddFilesId) {
            const item = homeworkList.find(i => i.id === currentAddFilesId);
            if (item) {
                if (!item.audios) item.audios = [];
                item.audios.push(audioObj);
                await saveToDB(item);
                renderList();
                showToast('音频已添加到作业');
                closeAudioExtractModal();
                openAddFilesModal(currentAddFilesId);
                return;
            }
        }
        const now = new Date();
        const title = `作业 ${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
        const item = {
            id: generateId(),
            title: title,
            teacher: '',
            deadline: null,
            notes: `从录屏提取: ${audioExtractFile.name}`,
            images: [],
            pdfs: [],
            audios: [audioObj],
            videos: [],
            category: '',
            done: false,
            createdAt: now.toISOString(),
            checkinAt: null
        };
        homeworkList.push(item);
        await saveToDB(item);
        renderList();
        updateStats();
        showToast('音频已保存，新作业已创建');
        closeAudioExtractModal();
    } catch (err) {
        console.error('保存失败:', err);
        showToast('保存失败: ' + err.message);
        btn.disabled = false;
        btn.textContent = '保存到作业';
    }
}

// 裁剪控制
function initTrimControls(duration) {
    audioExtractDuration = duration;
    trimStartTime = 0;
    trimEndTime = duration;
    isTrimmed = false;
    const startSlider = document.getElementById('trim-start');
    const endSlider = document.getElementById('trim-end');
    startSlider.max = duration;
    startSlider.value = 0;
    endSlider.max = duration;
    endSlider.value = duration;
    document.getElementById('trim-start-text').value = formatTime(0);
    document.getElementById('trim-end-text').value = formatTime(duration);
    document.getElementById('trim-duration-text').textContent = `时长: ${formatTime(duration)}`;
    document.getElementById('audio-trim-section').style.display = 'block';
}

function onTrimStartChange(val) {
    trimStartTime = parseFloat(val);
    if (trimStartTime >= trimEndTime) {
        trimStartTime = trimEndTime - 0.1;
        document.getElementById('trim-start').value = trimStartTime;
    }
    document.getElementById('trim-start-text').value = formatTime(trimStartTime);
    updateTrimDuration();
}

function onTrimEndChange(val) {
    trimEndTime = parseFloat(val);
    if (trimEndTime <= trimStartTime) {
        trimEndTime = trimStartTime + 0.1;
        document.getElementById('trim-end').value = trimEndTime;
    }
    document.getElementById('trim-end-text').value = formatTime(trimEndTime);
    updateTrimDuration();
}

function onTrimStartTextChange(val) {
    trimStartTime = Math.max(0, Math.min(parseTime(val), audioExtractDuration));
    document.getElementById('trim-start').value = trimStartTime;
    document.getElementById('trim-start-text').value = formatTime(trimStartTime);
    updateTrimDuration();
}

function onTrimEndTextChange(val) {
    trimEndTime = Math.max(0, Math.min(parseTime(val), audioExtractDuration));
    document.getElementById('trim-end').value = trimEndTime;
    document.getElementById('trim-end-text').value = formatTime(trimEndTime);
    updateTrimDuration();
}

function updateTrimDuration() {
    const dur = Math.max(0, trimEndTime - trimStartTime);
    document.getElementById('trim-duration-text').textContent = `时长: ${formatTime(dur)}`;
}

async function previewTrimmedAudio() {
    if (!audioExtractBuffer) return;
    const trimmed = trimAudioBuffer(audioExtractBuffer, trimStartTime, trimEndTime);
    const wavBlob = audioBufferToWav(trimmed);
    if (audioExtractBlobUrl) URL.revokeObjectURL(audioExtractBlobUrl);
    audioExtractBlobUrl = URL.createObjectURL(wavBlob);
    const player = document.getElementById('audio-extract-player');
    player.src = audioExtractBlobUrl;
    player.play();
    isTrimmed = true;
    const sizeMB = (wavBlob.size / 1024 / 1024).toFixed(1);
    document.getElementById('audio-extract-result-info').textContent = `裁剪后: ${formatTime(trimEndTime - trimStartTime)}，大小: ${sizeMB} MB`;
}

// 搜索处理
function handleSearch(value) {
    searchKeyword = value.trim();
    renderList();
}

// 多选删除模式
function toggleSelectMode() {
    selectMode = !selectMode;
    selectedIds.clear();
    const bar = document.getElementById('batch-bar');
    const btn = document.getElementById('btn-select-mode');
    bar.style.display = selectMode ? 'flex' : 'none';
    btn.classList.toggle('active', selectMode);
    updateSelectedCount();
    renderList();
}

function updateSelectedCount() {
    document.getElementById('selected-count').textContent = `已选 ${selectedIds.size} 项`;
    document.getElementById('select-all').checked = selectedIds.size > 0 && selectedIds.size === homeworkList.filter(i => {
        if (!currentFilter) return true;
        if (currentFilter === 'pending') return !i.done;
        if (currentFilter === 'done') return i.done;
        if (i.category) return i.category === currentFilter;
        return false;
    }).length;
}

function toggleSelectAll() {
    const checked = document.getElementById('select-all').checked;
    const visibleItems = homeworkList.filter(i => {
        if (!currentFilter) return true;
        if (currentFilter === 'pending') return !i.done;
        if (currentFilter === 'done') return i.done;
        if (i.category) return i.category === currentFilter;
        return false;
    });
    if (checked) {
        visibleItems.forEach(i => selectedIds.add(i.id));
    } else {
        selectedIds.clear();
    }
    updateSelectedCount();
    renderList();
}

function toggleSelectItem(id) {
    if (selectedIds.has(id)) {
        selectedIds.delete(id);
    } else {
        selectedIds.add(id);
    }
    updateSelectedCount();
    renderList();
}

// 批量删除
async function batchDelete() {
    if (selectedIds.size === 0) {
        showToast('请先选择要删除的作业');
        return;
    }
    if (!confirm(`确定删除选中的 ${selectedIds.size} 个作业吗？`)) return;
    for (const id of selectedIds) {
        await deleteFromDB(id);
    }
    homeworkList = homeworkList.filter(i => !selectedIds.has(i.id));
    selectedIds.clear();
    updateSelectedCount();
    renderList();
    updateStats();
    showToast('已批量删除');
}

// 批量移动分类
function openBatchMoveModal() {
    if (selectedIds.size === 0) {
        showToast('请先选择作业');
        return;
    }
    document.getElementById('batch-move-count').textContent = selectedIds.size;
    openModal('batch-move');
}

async function batchMoveToCategory(category) {
    let count = 0;
    for (const id of selectedIds) {
        const item = homeworkList.find(i => i.id === id);
        if (item) {
            item.category = category;
            await saveToDB(item);
            count++;
        }
    }
    selectedIds.clear();
    toggleSelectMode();
    renderList();
    closeModal('batch-move');
    showToast(`已移动 ${count} 个作业`);
}

// 批量加入复习
async function batchAddToReview() {
    if (selectedIds.size === 0) {
        showToast('请先选择要加入复习的作业');
        return;
    }
    let count = 0;
    let skipped = 0;
    for (const id of selectedIds) {
        const item = homeworkList.find(i => i.id === id);
        if (item && item.done) {
            if (!item.review) {
                item.review = true;
                await saveToDB(item);
                await addReviewItem(item);
            }
            count++;
        } else {
            skipped++;
        }
    }
    selectedIds.clear();
    toggleSelectMode();
    renderList();
    if (skipped > 0) {
        showToast(`已加入复习 ${count} 个，${skipped} 个未完成跳过`);
    } else {
        showToast(`已加入复习 ${count} 个作业`);
    }
}

// 删除作业
async function deleteHomework(id) {
    if (confirm('确定删除这个作业吗？')) {
        await deleteFromDB(id);
        homeworkList = homeworkList.filter(i => i.id !== id);
        renderList();
        updateStats();
        showToast('已删除');
    }
}

// 移动分类
let currentMoveId = null;

function openMoveModal(id) {
    currentMoveId = id;
    openModal('move');
}

async function moveToCategory(category) {
    if (!currentMoveId) return;
    const item = homeworkList.find(i => i.id === currentMoveId);
    if (item) {
        item.category = category;
        await saveToDB(item);
        renderList();
        showToast('已移动到' + getCategoryName(category));
    }
    closeModal('move');
    currentMoveId = null;
}

function getCategoryName(category) {
    const names = { image: '童谣', pdf: '分级绘本', audio: '音频', video: '视频', poetry: '古诗', '' : '未分类' };
    return names[category] || category;
}

// 打卡
function openCheckin(id) {
    currentHomeworkId = id;
    const item = homeworkList.find(i => i.id === id);
    document.getElementById('checkin-title').value = item.title;
    document.getElementById('checkin-notes').value = '';
    
    const imagesContainer = document.getElementById('checkin-images');
    if (item.images && item.images.length > 0) {
        imagesContainer.innerHTML = item.images.map((img, idx) => 
            `<img src="${img}" alt="作业图片 ${idx + 1}" onclick="viewImage(${homeworkList.indexOf(item)}, ${idx})">`
        ).join('');
    } else {
        imagesContainer.innerHTML = '';
    }
    
    const pdfsContainer = document.getElementById('checkin-pdfs');
    if (item.pdfs && item.pdfs.length > 0) {
        pdfsContainer.innerHTML = item.pdfs.map((pdf, idx) => {
            const pdfName = typeof pdf === 'string' ? pdf : pdf.name;
            return `<div class="pdf-badge" onclick="viewPdf(${homeworkList.indexOf(item)}, ${idx})">  ${pdfName}</div>`;
        }).join('');
    } else {
        pdfsContainer.innerHTML = '';
    }
    
    const audiosContainer = document.getElementById('checkin-audios');
    if (item.audios && item.audios.length > 0) {
        audiosContainer.innerHTML = item.audios.map(audio => {
            const audioName = typeof audio === 'string' ? audio : audio.name;
            const audioData = typeof audio === 'object' ? audio.data : null;
            if (audioData) {
                return `<div class="audio-item"><span class="audio-name">  ${audioName}</span><audio controls src="${audioData}"></audio></div>`;
            }
            return `<div class="audio-badge">  ${audioName}</div>`;
        }).join('');
    } else {
        audiosContainer.innerHTML = '';
    }
    
    openModal('checkin');
}

async function doCheckin() {
    const item = homeworkList.find(i => i.id === currentHomeworkId);
    if (item) {
        item.done = true;
        item.checkinAt = new Date().toISOString();
        item.notes = document.getElementById('checkin-notes').value.trim() || item.notes;
        await saveToDB(item);
    }
    renderList();
    updateStats();
    closeModal('checkin');
    showToast('打卡成功');
}

async function undoCheckin(id) {
    const item = homeworkList.find(i => i.id === id);
    if (item) {
        item.done = false;
        item.checkinAt = null;
        await saveToDB(item);
    }
    renderList();
    updateStats();
    showToast('已撤销打卡');
}

// 添加文件到已有作业
let currentAddFilesId = null;
let pendingFiles = [];

function openAddFilesModal(id) {
    currentAddFilesId = id;
    pendingFiles = [];
    const item = homeworkList.find(i => i.id === id);
    if (!item) return;
    document.getElementById('addfiles-title').value = item.title;
    document.getElementById('addfiles-list').innerHTML = '';
    document.getElementById('addfiles-input').value = '';
    openModal('addfiles');
}

function setupAddFilesInput() {
    document.getElementById('addfiles-input').addEventListener('change', (e) => {
        const files = Array.from(e.target.files);
        files.forEach(file => {
            pendingFiles.push(file);
        });
        updateAddFilesList();
        e.target.value = '';
    });
}

function updateAddFilesList() {
    const list = document.getElementById('addfiles-list');
    if (pendingFiles.length === 0) {
        list.innerHTML = '<div class="help-text">暂未选择文件</div>';
        return;
    }
    list.innerHTML = pendingFiles.map((file, idx) => {
        const ext = getExt(file.name);
        let icon = ' ';
        if (isImage(ext)) icon = ' ';
        else if (isPDF(ext)) icon = ' ';
        else if (isAudio(ext)) icon = ' ';
        else if (isVideo(ext)) icon = ' ';
        return `<div class="addfiles-item">
            <span>${icon} ${file.name}</span>
            <button class="btn btn-danger btn-sm" onclick="removePendingFile(${idx})">×</button>
        </div>`;
    }).join('');
}

function removePendingFile(idx) {
    pendingFiles.splice(idx, 1);
    updateAddFilesList();
}

async function confirmAddFiles() {
    if (pendingFiles.length === 0) {
        showToast('请先选择文件');
        return;
    }
    const item = homeworkList.find(i => i.id === currentAddFilesId);
    if (!item) return;
    if (!item.images) item.images = [];
    if (!item.pdfs) item.pdfs = [];
    if (!item.audios) item.audios = [];
    if (!item.videos) item.videos = [];
    let addedCount = 0;
    const batchFingerprints = new Set();
    for (const file of pendingFiles) {
        const ext = getExt(file.name);
        try {
            const base64 = await readFileAsBase64(file);
            if (isFileDuplicate(base64, batchFingerprints)) continue;
            batchFingerprints.add(getFileFingerprint(base64));
            if (isImage(ext)) {
                const compressed = await compressImage(base64, 800, 0.7);
                item.images.push(compressed);
            } else if (isPDF(ext)) {
                item.pdfs.push({ name: file.name, data: base64 });
            } else if (isAudio(ext)) {
                item.audios.push({ name: file.name, data: base64 });
            } else if (isVideo(ext)) {
                item.videos.push({ name: file.name, data: base64 });
            }
            addedCount++;
        } catch (err) {
            console.error('读取文件失败:', file.name, err);
        }
    }
    await saveToDB(item);
    renderList();
    closeModal('addfiles');
    pendingFiles = [];
    showToast(`已添加 ${addedCount} 个文件（跳过重复）`);
}

// 修改作业标题
async function editTitle(id) {
    const item = homeworkList.find(i => i.id === id);
    if (!item) return;
    const newTitle = prompt('修改作业标题', item.title);
    if (newTitle !== null && newTitle.trim() !== '') {
        item.title = newTitle.trim();
        await saveToDB(item);
        renderList();
        showToast('标题已修改');
    }
}

// 图片查看器
function viewImage(hwIdx, imgIdx) {
    const item = homeworkList[hwIdx];
    if (!item || !item.images || !item.images[imgIdx]) return;
    document.getElementById('viewer-image').src = item.images[imgIdx];
    document.getElementById('image-viewer').style.display = 'flex';
}

function closeImageViewer() {
    document.getElementById('image-viewer').style.display = 'none';
}

// 图片旋转
async function rotateImage(hwId, imgIndex, degree) {
    const item = homeworkList.find(i => i.id === hwId);
    if (!item || !item.images || !item.images[imgIndex]) return;
    const img = new Image();
    img.src = item.images[imgIndex];
    img.onload = async () => {
        const canvas = document.createElement('canvas');
        if (degree === 90 || degree === -90) {
            canvas.width = img.height;
            canvas.height = img.width;
        } else {
            canvas.width = img.width;
            canvas.height = img.height;
        }
        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(degree * Math.PI / 180);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        const rotatedBase64 = canvas.toDataURL('image/jpeg', 0.8);
        item.images[imgIndex] = rotatedBase64;
        saveToDB(item).then(() => {
            renderList();
            showToast('图片已旋转');
        });
    };
}

// PDF查看器
function viewPdf(hwIdx, pdfIdx) {
    const item = homeworkList[hwIdx];
    if (!item || !item.pdfs || !item.pdfs[pdfIdx]) return;
    const pdf = item.pdfs[pdfIdx];
    const pdfData = typeof pdf === 'object' ? pdf.data : pdf;
    const pdfName = typeof pdf === 'object' ? pdf.name : 'PDF';
    document.getElementById('pdf-viewer-title').textContent = pdfName;
    const iframe = document.getElementById('pdf-iframe');
    iframe.src = pdfData;
    document.getElementById('pdf-viewer').style.display = 'flex';
}

function closePdfViewer() {
    document.getElementById('pdf-viewer').style.display = 'none';
    document.getElementById('pdf-iframe').src = '';
}

// 粘贴区域
function setupPasteArea() {
    const pasteArea = document.getElementById('paste-area');
    if (!pasteArea) return;
    pasteArea.addEventListener('paste', (e) => {
        const items = e.clipboardData.items;
        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf('image') !== -1) {
                const file = items[i].getAsFile();
                const reader = new FileReader();
                reader.onload = (event) => {
                    pastedImages.push(event.target.result);
                    updatePastePreview();
                };
                reader.readAsDataURL(file);
            }
        }
    });
}

function updatePastePreview() {
    const preview = document.getElementById('paste-preview');
    if (!preview) return;
    preview.innerHTML = pastedImages.map((img, idx) =>
        `<img src="${img}" style="max-width:100px;margin:4px;border-radius:4px;">`
    ).join('');
}

function importFromRichPaste() {
    const pasteArea = document.getElementById('paste-area');
    const text = pasteArea.innerText.trim();
    if (!text && pastedImages.length === 0) {
        showToast('请先粘贴内容');
        return;
    }
    if (pastedImages.length > 0) {
        const item = {
            id: generateId(),
            title: text.substring(0, 50) || '粘贴导入',
            teacher: '',
            deadline: null,
            notes: text,
            images: pastedImages,
            pdfs: [],
            audios: [],
            videos: [],
            category: '',
            done: false,
            createdAt: new Date().toISOString(),
            checkinAt: null
        };
        homeworkList.push(item);
        saveToDB(item).then(() => {
            renderList();
            updateStats();
            showToast('导入成功');
            pastedImages = [];
            pasteArea.innerHTML = '';
            document.getElementById('paste-preview').innerHTML = '';
        });
    } else {
        importFromText(text);
    }
}

// 文本导入
function importFromText(text) {
    const lines = text.split('\n').filter(l => l.trim());
    if (lines.length === 0) return;
    lines.forEach(line => {
        const item = {
            id: generateId(),
            title: line.substring(0, 100),
            teacher: '',
            deadline: null,
            notes: line,
            images: [],
            pdfs: [],
            audios: [],
            videos: [],
            category: '',
            done: false,
            createdAt: new Date().toISOString(),
            checkinAt: null
        };
        homeworkList.push(item);
        saveToDB(item);
    });
    renderList();
    updateStats();
    showToast(`导入 ${lines.length} 条记录`);
}

// 拖放区域
function setupDropZone() {
    const dropZone = document.getElementById('drop-zone');
    if (!dropZone) return;
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
    });
    dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('dragover');
    });
    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        const items = e.dataTransfer.items;
        if (items) {
            const entries = [];
            for (let i = 0; i < items.length; i++) {
                const entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
                if (entry) entries.push(entry);
            }
            if (entries.length > 0) {
                handleDropEntries(entries);
            } else {
                handleFiles(Array.from(e.dataTransfer.files));
            }
        } else {
            handleFiles(Array.from(e.dataTransfer.files));
        }
    });
}

async function handleDropEntries(entries) {
    const files = [];
    async function readEntry(entry) {
        if (entry.isFile) {
            const file = await new Promise((resolve) => entry.file(resolve));
            files.push(file);
        } else if (entry.isDirectory) {
            const reader = entry.createReader();
            const entries = await new Promise((resolve) => reader.readEntries(resolve));
            for (const e of entries) await readEntry(e);
        }
    }
    for (const entry of entries) await readEntry(entry);
    if (files.length > 0) handleFiles(files, true);
}

// 文件处理主函数
async function handleFiles(files, skipDuplicate = false) {
    const progressBar = document.getElementById('import-progress');
    const progressFill = document.getElementById('progress-fill');
    const progressText = document.getElementById('progress-text');
    const resultDiv = document.getElementById('import-result');
    progressBar.style.display = 'block';
    resultDiv.innerHTML = '';
    const batchFingerprints = new Set();
    const initialListLength = homeworkList.length;
    const textFiles = [];
    const imageFiles = [];
    const pdfFiles = [];
    const audioFiles = [];
    const videoFiles = [];
    for (const file of files) {
        const ext = getExt(file.name);
        if (['txt', 'html', 'htm'].includes(ext)) textFiles.push(file);
        else if (isImage(ext)) imageFiles.push(file);
        else if (isPDF(ext)) pdfFiles.push(file);
        else if (isAudio(ext)) audioFiles.push(file);
        else if (isVideo(ext)) videoFiles.push(file);
    }
    let totalHomework = 0, totalImages = 0, totalPDFs = 0, totalAudios = 0, totalVideos = 0;

    // 处理文本文件
    for (const textFile of textFiles) {
        try {
            const text = await readFileAsText(textFile);
            const group = groupImportedFiles(text, textFile, imageFiles, pdfFiles, audioFiles, videoFiles);
            if (group.title) {
                homeworkList.push({
                    id: generateId(),
                    title: group.title,
                    teacher: group.teacher || '',
                    deadline: group.deadline || null,
                    notes: group.notes || '',
                    images: group.images,
                    pdfs: group.pdfs,
                    audios: group.audios,
                    videos: group.videos,
                    category: '',
                    done: false,
                    createdAt: new Date().toISOString(),
                    checkinAt: null
                });
                totalHomework++;
                totalImages += group.images.length;
                totalPDFs += group.pdfs.length;
                totalAudios += group.audios.length;
                totalVideos += group.videos.length;
            }
        } catch (err) {
            console.error('读取文本失败:', textFile.name, err);
        }
    }

    // 处理独立图片
    const usedImages = new Set();
    textFiles.forEach(f => {
        const dirPath = (f.webkitRelativePath || f.name).substring(0, (f.webkitRelativePath || f.name).lastIndexOf('/') + 1);
        imageFiles.forEach(img => {
            const imgPath = img.webkitRelativePath || img.name;
            if (imgPath.startsWith(dirPath) || dirPath === '') usedImages.add(img);
        });
    });
    const standaloneImages = imageFiles.filter(img => !usedImages.has(img));
    if (standaloneImages.length > 0) {
        progressText.textContent = `处理独立图片 (${standaloneImages.length} 张)...`;
        for (const imgFile of standaloneImages) {
            try {
                const base64 = await readFileAsBase64(imgFile);
                const compressed = await compressImage(base64, 800, 0.7);
                if (!skipDuplicate && isFileDuplicate(base64, batchFingerprints)) continue;
                batchFingerprints.add(getFileFingerprint(base64));
                const title = imgFile.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
                homeworkList.push({
                    id: generateId(),
                    title: title,
                    teacher: '',
                    deadline: null,
                    notes: '',
                    images: [compressed],
                    pdfs: [],
                    audios: [],
                    videos: [],
                    category: '',
                    done: false,
                    createdAt: new Date().toISOString(),
                    checkinAt: null
                });
                totalHomework++;
                totalImages++;
            } catch (err) {
                console.error('读取图片失败:', imgFile.name, err);
            }
        }
    }

    // 处理独立PDF
    const usedPDFs = new Set();
    textFiles.forEach(f => {
        const dirPath = (f.webkitRelativePath || f.name).substring(0, (f.webkitRelativePath || f.name).lastIndexOf('/') + 1);
        pdfFiles.forEach(pdf => {
            const pdfPath = pdf.webkitRelativePath || pdf.name;
            if (pdfPath.startsWith(dirPath) || dirPath === '') usedPDFs.add(pdf);
        });
    });
    const standalonePDFs = pdfFiles.filter(pdf => !usedPDFs.has(pdf));
    if (standalonePDFs.length > 0) {
        for (const pdfFile of standalonePDFs) {
            try {
                const base64 = await readFileAsBase64(pdfFile);
                if (!skipDuplicate && isFileDuplicate(base64, batchFingerprints)) continue;
                batchFingerprints.add(getFileFingerprint(base64));
                const title = pdfFile.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
                homeworkList.push({
                    id: generateId(),
                    title: title,
                    teacher: '',
                    deadline: null,
                    notes: '',
                    images: [],
                    pdfs: [{ name: pdfFile.name, data: base64 }],
                    audios: [],
                    videos: [],
                    category: '',
                    done: false,
                    createdAt: new Date().toISOString(),
                    checkinAt: null
                });
                totalHomework++;
                totalPDFs++;
            } catch (err) {
                console.error('读取PDF失败:', pdfFile.name, err);
            }
        }
    }

    // 处理独立音频
    const usedAudios = new Set();
    textFiles.forEach(f => {
        const dirPath = (f.webkitRelativePath || f.name).substring(0, (f.webkitRelativePath || f.name).lastIndexOf('/') + 1);
        audioFiles.forEach(audio => {
            const audioPath = audio.webkitRelativePath || audio.name;
            if (audioPath.startsWith(dirPath) || dirPath === '') usedAudios.add(audio);
        });
    });
    const standaloneAudios = audioFiles.filter(audio => !usedAudios.has(audio));
    if (standaloneAudios.length > 0) {
        for (const audioFile of standaloneAudios) {
            try {
                const base64 = await readFileAsBase64(audioFile);
                if (!skipDuplicate && isFileDuplicate(base64, batchFingerprints)) continue;
                batchFingerprints.add(getFileFingerprint(base64));
                const title = audioFile.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
                homeworkList.push({
                    id: generateId(),
                    title: title,
                    teacher: '',
                    deadline: null,
                    notes: '',
                    images: [],
                    pdfs: [],
                    audios: [{ name: audioFile.name, data: base64 }],
                    videos: [],
                    category: '',
                    done: false,
                    createdAt: new Date().toISOString(),
                    checkinAt: null
                });
                totalHomework++;
                totalAudios++;
            } catch (err) {
                console.error('读取音频失败:', audioFile.name, err);
            }
        }
    }

    // 处理独立视频
    const usedVideos = new Set();
    textFiles.forEach(f => {
        const dirPath = (f.webkitRelativePath || f.name).substring(0, (f.webkitRelativePath || f.name).lastIndexOf('/') + 1);
        videoFiles.forEach(video => {
            const videoPath = video.webkitRelativePath || video.name;
            if (videoPath.startsWith(dirPath) || dirPath === '') usedVideos.add(video);
        });
    });
    const standaloneVideos = videoFiles.filter(video => !usedVideos.has(video));
    if (standaloneVideos.length > 0) {
        for (const videoFile of standaloneVideos) {
            try {
                const base64 = await readFileAsBase64(videoFile);
                if (!skipDuplicate && isFileDuplicate(base64, batchFingerprints)) continue;
                batchFingerprints.add(getFileFingerprint(base64));
                const title = videoFile.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
                homeworkList.push({
                    id: generateId(),
                    title: title,
                    teacher: '',
                    deadline: null,
                    notes: '',
                    images: [],
                    pdfs: [],
                    audios: [],
                    videos: [{ name: videoFile.name, data: base64 }],
                    category: '',
                    done: false,
                    createdAt: new Date().toISOString(),
                    checkinAt: null
                });
                totalHomework++;
                totalVideos++;
            } catch (err) {
                console.error('读取视频失败:', videoFile.name, err);
            }
        }
    }
    
    progressText.textContent = `完成！${totalHomework} 个作业, ${totalImages} 张图片, ${totalPDFs} 个PDF, ${totalAudios} 个音频, ${totalVideos} 个视频`;
    progressFill.style.width = '100%';
    
    const newItems = homeworkList.slice(initialListLength);
    for (const item of newItems) {
        await saveToDB(item);
    }
    renderList();
    updateStats();
    
    setTimeout(() => {
        progressBar.style.display = 'none';
    }, 5000);
}

function readFileAsText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });
}

function groupImportedFiles(text, textFile, imageFiles, pdfFiles, audioFiles, videoFiles) {
    const dirPath = (textFile.webkitRelativePath || textFile.name).substring(0, (textFile.webkitRelativePath || textFile.name).lastIndexOf('/') + 1);
    const lines = text.split('\n').filter(l => l.trim());
    const title = lines[0]?.substring(0, 100) || textFile.name.replace(/\.[^.]+$/, '');
    const relatedImages = imageFiles.filter(img => {
        const imgPath = img.webkitRelativePath || img.name;
        return imgPath.startsWith(dirPath);
    });
    const relatedPDFs = pdfFiles.filter(pdf => {
        const pdfPath = pdf.webkitRelativePath || pdf.name;
        return pdfPath.startsWith(dirPath);
    });
    const relatedAudios = audioFiles.filter(audio => {
        const audioPath = audio.webkitRelativePath || audio.name;
        return audioPath.startsWith(dirPath);
    });
    const relatedVideos = videoFiles.filter(video => {
        const videoPath = video.webkitRelativePath || video.name;
        return videoPath.startsWith(dirPath);
    });
    return {
        title,
        teacher: '',
        deadline: null,
        notes: text.substring(0, 200),
        images: [],
        pdfs: [],
        audios: [],
        videos: []
    };
}

// PDF导入
async function importPDFFromFiles(files) {
    const progressBar = document.getElementById('import-progress');
    const progressFill = document.getElementById('progress-fill');
    const progressText = document.getElementById('progress-text');
    progressBar.style.display = 'block';
    let count = 0;
    for (const file of files) {
        try {
            const base64 = await readFileAsBase64(file);
            const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' ');
            homeworkList.push({
                id: generateId(),
                title: title,
                teacher: '',
                deadline: null,
                notes: `PDF: ${file.name}`,
                images: [],
                pdfs: [{ name: file.name, data: base64 }],
                audios: [],
                videos: [],
                category: 'pdf',
                done: false,
                createdAt: new Date().toISOString(),
                checkinAt: null
            });
            await saveToDB(homeworkList[homeworkList.length - 1]);
            count++;
        } catch (err) {
            console.error('导入PDF失败:', file.name, err);
        }
    }
    progressText.textContent = `完成！导入 ${count} 个PDF`;
    progressFill.style.width = '100%';
    renderList();
    updateStats();
    showToast(`导入 ${count} 个PDF`);
    setTimeout(() => { progressBar.style.display = 'none'; }, 3000);
}

// 导出/导入备份
function exportJSON() {
    const data = JSON.stringify(homeworkList, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `homework_backup_${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('完整备份导出成功');
}

function importBackupJSON(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const data = JSON.parse(e.target.result);
                if (!Array.isArray(data)) {
                    reject('备份文件格式错误');
                    return;
                }
                let imported = 0;
                let skipped = 0;
                for (const item of data) {
                    if (homeworkList.some(h => h.id === item.id)) {
                        skipped++;
                        continue;
                    }
                    homeworkList.push(item);
                    await saveToDB(item);
                    imported++;
                }
                renderList();
                updateStats();
                resolve({ imported, skipped });
            } catch (err) {
                reject('解析备份文件失败: ' + err.message);
            }
        };
        reader.onerror = () => reject('读取文件失败');
        reader.readAsText(file);
    });
}

async function handleBackupImport(event) {
    const file = event.target.files[0];
    if (!file) return;
    const infoEl = document.getElementById('backup-import-info');
    infoEl.textContent = '正在导入...';
    try {
        const result = await importBackupJSON(file);
        infoEl.textContent = `导入完成：新增 ${result.imported} 条，跳过重复 ${result.skipped} 条`;
        showToast(`备份恢复成功，新增 ${result.imported} 条`);
    } catch (err) {
        infoEl.textContent = '导入失败: ' + err;
        showToast('导入失败');
    }
    event.target.value = '';
}

// 清空所有数据
async function clearAllData() {
    if (!confirm('确定要清空所有数据吗？此操作不可恢复！')) return;
    if (!confirm('再次确认：真的要删除所有作业数据吗？')) return;
    homeworkList = [];
    await clearDB();
    renderList();
    updateStats();
    showToast('所有数据已清空');
}

// 复习系统
let reviewDB = null;
let reviewList = [];
let currentReviewFilter = 'due';
let currentReviewId = null;

function initReviewDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('review_db', 1);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains('reviews')) {
                database.createObjectStore('reviews', { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => {
            reviewDB = e.target.result;
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

function loadReviewData() {
    return new Promise((resolve, reject) => {
        const tx = reviewDB.transaction('reviews', 'readonly');
        const store = tx.objectStore('reviews');
        const request = store.getAll();
        request.onsuccess = () => {
            reviewList = request.result || [];
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

function saveReviewToDB(item) {
    return new Promise((resolve, reject) => {
        const tx = reviewDB.transaction('reviews', 'readwrite');
        const store = tx.objectStore('reviews');
        const request = store.put(item);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

function deleteReviewFromDB(id) {
    return new Promise((resolve, reject) => {
        const tx = reviewDB.transaction('reviews', 'readwrite');
        const store = tx.objectStore('reviews');
        const request = store.delete(id);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

async function addReviewItem(item) {
    const reviewItem = {
        id: item.id,
        title: item.title,
        images: item.images,
        pdfs: item.pdfs,
        audios: item.audios,
        videos: item.videos,
        reviewLevel: 0,
        reviewInterval: 1,
        reviewCount: 0,
        nextReviewAt: new Date().toISOString(),
        qualityHistory: [],
        maxInterval: 365
    };
    await saveReviewToDB(reviewItem);
    reviewList.push(reviewItem);
}

function openReviewList() {
    switchPage('review');
}

function renderReviewList() {
    const container = document.getElementById('review-list');
    if (!container) return;
    const now = new Date();
    const dueItems = reviewList.filter(r => new Date(r.nextReviewAt) <= now);
    const upcomingItems = reviewList.filter(r => new Date(r.nextReviewAt) > now);
    let filteredItems;
    if (currentReviewFilter === 'due') {
        filteredItems = dueItems;
    } else if (currentReviewFilter === 'upcoming') {
        filteredItems = upcomingItems;
    } else {
        filteredItems = [...dueItems, ...upcomingItems];
    }
    if (filteredItems.length === 0) {
        container.innerHTML = '<div class="empty-state"><div class="empty-icon"> </div><p>暂无复习内容</p></div>';
        return;
    }
    container.innerHTML = filteredItems.map(item => `
        <div class="homework-card">
            <div class="card-header">
                <div class="card-title-row">
                    <span class="card-title">${item.title}</span>
                    <span class="status-badge">${item.reviewCount > 0 ? '复习中' : '新加入'}</span>
                </div>
            </div>
            <div class="card-body">
                ${item.images && item.images.length > 0 ? `<div class="homework-images">${item.images.slice(0,3).map(img => `<img src="${img}" style="max-width:80px;border-radius:4px;">`).join('')}</div>` : ''}
                ${item.audios && item.audios.length > 0 ? item.audios.map(audio => {
                    const audioData = typeof audio === 'object' ? audio.data : null;
                    return audioData ? `<audio controls src="${audioData}" style="width:100%;"></audio>` : '';
                }).join('') : ''}
            </div>
            <div class="card-actions">
                <button class="btn btn-primary btn-sm" onclick="openReviewModal('${item.id}')">复习</button>
                <button class="btn btn-danger btn-sm" onclick="deleteReview('${item.id}')">移除</button>
            </div>
        </div>
    `).join('');
}

function openReviewModal(id) {
    currentReviewId = id;
    openModal('review');
}

async function saveReviewSettings() {
    if (!currentReviewId) return;
    const item = reviewList.find(r => r.id === currentReviewId);
    if (!item) return;
    const quality = parseInt(document.getElementById('review-quality')?.value || '3');
    item.qualityHistory.push(quality);
    if (item.qualityHistory.length > 5) item.qualityHistory.shift();
    item.reviewCount++;
    const avgQuality = item.qualityHistory.reduce((a, b) => a + b, 0) / item.qualityHistory.length;
    item.reviewInterval = ankiSchedule(item.reviewInterval, avgQuality, item.maxInterval);
    item.nextReviewAt = new Date(Date.now() + item.reviewInterval * 24 * 60 * 60 * 1000).toISOString();
    item.reviewLevel = avgQuality >= 3 ? 2 : avgQuality >= 2 ? 1 : 0;
    await saveReviewToDB(item);
    closeModal('review');
    renderReviewList();
    showToast('复习记录已保存');
}

function ankiSchedule(interval, quality, maxInterval) {
    if (quality < 2) return 1;
    if (quality < 3) return Math.ceil(interval * 1.2);
    if (quality < 4) return Math.ceil(interval * 2.5);
    return Math.min(Math.ceil(interval * 2.5), maxInterval);
}

async function deleteReview(id) {
    if (confirm('确定移除此复习项？')) {
        await deleteReviewFromDB(id);
        reviewList = reviewList.filter(r => r.id !== id);
        const hw = homeworkList.find(i => i.id === id);
        if (hw) {
            hw.review = false;
            await saveToDB(hw);
        }
        renderReviewList();
        showToast('已移除');
    }
}

// 统计页
function renderStats() {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const weekDone = homeworkList.filter(h => h.done && h.checkinAt && new Date(h.checkinAt) >= weekAgo).length;
    const weekTotal = homeworkList.filter(h => h.createdAt && new Date(h.createdAt) >= weekAgo).length;
    document.getElementById('week-done').textContent = weekDone;
    document.getElementById('week-rate').textContent = weekTotal > 0 ? Math.round(weekDone / weekTotal * 100) + '%' : '0%';
}

// ====== 播放列表 ======
let playlist = [];
let playlistIndex = -1;
let playlistMode = 'sequence'; // sequence | loop | single
let playlistDb = null;
const playlistDB = 'playlist_db';
const playlistStore = 'playlist';

// 初始化播放列表数据库
function initPlaylistDB() {
    return new Promise((resolve) => {
        const request = indexedDB.open(playlistDB, 1);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains(playlistStore)) {
                database.createObjectStore(playlistStore, { keyPath: 'id' });
            }
        };
        request.onsuccess = (e) => {
            playlistDb = e.target.result;
            const tx = playlistDb.transaction(playlistStore, 'readonly');
            const getAll = tx.objectStore(playlistStore).getAll();
            getAll.onsuccess = () => { playlist = getAll.result || []; resolve(); };
            getAll.onerror = () => resolve();
        };
        request.onerror = () => resolve();
    });
}

function savePlaylistItem(item) {
    return new Promise((resolve) => {
        if (!playlistDb) return resolve();
        const tx = playlistDb.transaction(playlistStore, 'readwrite');
        tx.objectStore(playlistStore).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
    });
}

function deletePlaylistItem(id) {
    return new Promise((resolve) => {
        if (!playlistDb) return resolve();
        const tx = playlistDb.transaction(playlistStore, 'readwrite');
        tx.objectStore(playlistStore).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
    });
}

function clearPlaylistDB() {
    return new Promise((resolve) => {
        if (!playlistDb) return resolve();
        const tx = playlistDb.transaction(playlistStore, 'readwrite');
        tx.objectStore(playlistStore).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
    });
}

// 添加作业音频到播放列表
async function addToPlaylist(homeworkId) {
    const hw = homeworkList.find(i => i.id === homeworkId);
    if (!hw || !hw.audios || hw.audios.length === 0) {
        showToast('该作业没有音频文件');
        return;
    }

    let added = 0;
    for (const audio of hw.audios) {
        const audioName = typeof audio === 'string' ? audio : audio.name;
        const audioData = typeof audio === 'object' ? audio.data : null;
        const baiduFsId = typeof audio === 'object' ? audio.baiduFsId : null;

        // 检查是否已存在
        const exists = playlist.some(p => p.name === audioName && p.homeworkId === homeworkId);
        if (exists) continue;

        const item = {
            id: 'pl_' + generateId(),
            homeworkId: homeworkId,
            name: audioName,
            data: audioData,
            baiduFsId: baiduFsId,
            title: hw.title,
            addedAt: new Date().toISOString()
        };

        playlist.push(item);
        await savePlaylistItem(item);
        added++;
    }

    if (added > 0) {
        renderPlaylist();
        showToast(`已添加 ${added} 首到播放列表`);
    } else {
        showToast('这些音频已在播放列表中');
    }
}

// 从播放列表移除
async function removeFromPlaylist(itemId) {
    playlist = playlist.filter(p => p.id !== itemId);
    await deletePlaylistItem(itemId);
    renderPlaylist();
    showToast('已移除');
}

// 清空播放列表
async function playlistClear() {
    if (!confirm('确定清空播放列表？')) return;
    playlist = [];
    await clearPlaylistDB();
    playlistIndex = -1;
    document.getElementById('playlist-player').style.display = 'none';
    renderPlaylist();
    showToast('播放列表已清空');
}

// 加载今日打卡任务中的音频
async function playlistLoadDaily() {
    const today = dailyCurrentDate;
    const tasks = await loadDailyTasks(today);
    let added = 0;

    for (const task of tasks) {
        const hw = homeworkList.find(h => h.id === task.homeworkId);
        if (!hw || !hw.audios || hw.audios.length === 0) continue;

        for (const audio of hw.audios) {
            const audioName = typeof audio === 'string' ? audio.split('/').pop() : audio.name;
            const audioData = typeof audio === 'object' ? audio.data : audio;
            const baiduFsId = typeof audio === 'object' ? audio.baiduFsId : null;

            // 检查是否已存在
            const exists = playlist.some(p => p.name === audioName && p.homeworkId === hw.id);
            if (exists) continue;

            const item = {
                id: 'pl_' + generateId(),
                homeworkId: hw.id,
                name: audioName,
                data: audioData,
                baiduFsId: baiduFsId,
                title: hw.title,
                addedAt: new Date().toISOString()
            };

            playlist.push(item);
            await savePlaylistItem(item);
            added++;
        }
    }

    if (added > 0) {
        renderPlaylist();
        showToast(`已加载 ${added} 首今日音频`);
    } else {
        showToast('今日任务中没有新音频');
    }
}

// 渲染播放列表
function renderPlaylist() {
    const container = document.getElementById('playlist-list');
    const totalEl = document.getElementById('playlist-stat-total');
    const durationEl = document.getElementById('playlist-stat-duration');

    totalEl.textContent = playlist.length;
    durationEl.textContent = playlist.length > 0 ? `${playlist.length} 首` : '0:00';

    if (playlist.length === 0) {
        container.innerHTML = '<div class="playlist-empty"><div class="icon"> </div><p>播放列表为空</p><p style="font-size:13px;margin-top:8px">在作业卡片点击「加入播放列表」添加音频</p></div>';
        return;
    }

    container.innerHTML = playlist.map((item, idx) => {
        const isPlaying = idx === playlistIndex;
        return `<div class="playlist-item ${isPlaying ? 'playing' : ''}" onclick="playlistPlay(${idx})">
            <div class="playlist-item-index">${isPlaying ? ' ' : idx + 1}</div>
            <div class="playlist-item-info">
                <div class="playlist-item-name">${escapeHtml(item.name)}</div>
                <div class="playlist-item-meta">${escapeHtml(item.title || '')}</div>
            </div>
            <button class="playlist-item-remove" onclick="event.stopPropagation();removeFromPlaylist('${item.id}')">×</button>
        </div>`;
    }).join('');
}

// 播放指定索引
function playlistPlay(index) {
    if (index < 0 || index >= playlist.length) return;

    const item = playlist[index];
    playlistIndex = index;

    const audio = document.getElementById('playlist-audio');
    const titleEl = document.getElementById('playlist-now-title');
    const metaEl = document.getElementById('playlist-now-meta');
    const playerDiv = document.getElementById('playlist-player');

    playerDiv.style.display = 'block';
    titleEl.textContent = item.name;
    metaEl.textContent = item.title || '';

    // 设置播放模式
    updatePlayMode();

    // 播放音频
    if (item.data) {
        audio.src = item.data;
        audio.play();
    } else if (item.baiduFsId) {
        // 从百度网盘懒加载
        titleEl.textContent = item.name + ' (加载中...)';
        baiduLazyLoad(item).then(data => {
            if (data) {
                audio.src = data;
                audio.play();
                titleEl.textContent = item.name;
            } else {
                titleEl.textContent = item.name + ' (加载失败)';
            }
        });
    }

    document.getElementById('playlist-play-btn').textContent = '⏸';
    renderPlaylist();
}

// 播放/暂停切换
function playlistTogglePlay() {
    const audio = document.getElementById('playlist-audio');
    const btn = document.getElementById('playlist-play-btn');

    if (audio.paused) {
        if (playlistIndex < 0 && playlist.length > 0) {
            playlistPlay(0);
        } else {
            audio.play();
            btn.textContent = '⏸';
        }
    } else {
        audio.pause();
        btn.textContent = '▶';
    }
}

// 上一首
function playlistPrev() {
    if (playlist.length === 0) return;
    let idx = playlistIndex - 1;
    if (idx < 0) idx = playlist.length - 1;
    playlistPlay(idx);
}

// 下一首
function playlistNext() {
    if (playlist.length === 0) return;
    let idx = playlistIndex + 1;
    if (idx >= playlist.length) idx = 0;
    playlistPlay(idx);
}

// 切换播放模式
function playlistCycleMode() {
    const modes = ['sequence', 'loop', 'single'];
    const labels = { sequence: '顺序播放', loop: '列表循环', single: '单曲循环' };
    const icons = { sequence: ' ', loop: ' ', single: ' ' };

    const currentIdx = modes.indexOf(playlistMode);
    playlistMode = modes[(currentIdx + 1) % modes.length];

    document.getElementById('playlist-mode-btn').textContent = icons[playlistMode];
    document.getElementById('playlist-mode-text').textContent = labels[playlistMode];
    document.getElementById('playlist-mode-btn').classList.toggle('active', playlistMode !== 'sequence');

    updatePlayMode();
    showToast(labels[playlistMode]);
}

function updatePlayMode() {
    const audio = document.getElementById('playlist-audio');
    if (playlistMode === 'single') {
        audio.loop = true;
    } else {
        audio.loop = false;
    }
}

// 全部播放
function playlistPlayAll() {
    if (playlist.length === 0) {
        showToast('播放列表为空');
        return;
    }
    playlistPlay(0);
}

// 音频结束事件
function setupPlaylistControls() {
    const audio = document.getElementById('playlist-audio');
    if (!audio) return;

    audio.addEventListener('ended', () => {
        document.getElementById('playlist-play-btn').textContent = '▶';
        if (playlistMode === 'single') return;
        if (playlistMode === 'loop' || playlistIndex < playlist.length - 1) {
            playlistNext();
        }
    });

    audio.addEventListener('play', () => {
        document.getElementById('playlist-play-btn').textContent = '⏸';
    });

    audio.addEventListener('pause', () => {
        document.getElementById('playlist-play-btn').textContent = '▶';
    });
}

// ====== 访问密码验证 ======
const SESSION_TOKEN = localStorage.getItem('session_token') || '';

function getTokenParam() {
    return SESSION_TOKEN ? '?token=' + encodeURIComponent(SESSION_TOKEN) : '';
}

async function apiFetch(url, options = {}) {
    const separator = url.includes('?') ? '&' : '?';
    const urlWithToken = url + separator + 'token=' + encodeURIComponent(SESSION_TOKEN);
    const resp = await fetch(urlWithToken, options);
    if (resp.status === 401) {
        localStorage.removeItem('session_token');
        location.reload();
        throw new Error('需要重新登录');
    }
    return resp;
}

// ====== 百度网盘集成（自动检测域名） ======
const BAIDU_SERVER = window.location.origin;
const BAIDU_API_KEY = 'z8CsOtTxR42ly8O5gOB44hTfGTncrYJj';

function baiduLogin() {
    const redirectUri = encodeURIComponent(BAIDU_SERVER + '/callback');
    const scope = 'basic,netdisk';
    const url = `https://openapi.baidu.com/oauth/2.0/authorize?client_id=${BAIDU_API_KEY}&redirect_uri=${redirectUri}&response_type=code&scope=${scope}&display=page`;
    window.open(url, '_blank');
    showToast('请在新窗口中完成百度账号授权');
    setTimeout(() => baiduCheckStatus(), 5000);
}

async function baiduCheckStatus() {
    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/status`);
        const data = await resp.json();
        if (data.logged_in) {
            document.getElementById('baidu-login-section').style.display = 'none';
            document.getElementById('baidu-search-section').style.display = 'block';
            document.getElementById('baidu-status').textContent = '✅ 已登录';
            baiduLoadRoot();
        } else {
            document.getElementById('baidu-login-section').style.display = 'block';
            document.getElementById('baidu-search-section').style.display = 'none';
        }
    } catch (e) {
        document.getElementById('baidu-status').textContent = '⚠️ 无法连接后端服务器，请先启动 server.py';
    }
}

async function baiduSearch() {
    const keyword = document.getElementById('baidu-search-input').value.trim();
    if (!keyword) {
        showToast('请输入搜索关键词');
        return;
    }
    document.getElementById('baidu-status').textContent = '搜索中...';
    document.getElementById('baidu-file-list').innerHTML = '';
    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/search?key=${encodeURIComponent(keyword)}&num=50`);
        const data = await resp.json();
        if (data.error) {
            document.getElementById('baidu-status').textContent = '❌ ' + data.error;
            return;
        }
        const list = data.list || [];
        document.getElementById('baidu-status').textContent = `找到 ${list.length} 个文件`;
        renderBaiduFiles(list);
    } catch (e) {
        document.getElementById('baidu-status').textContent = '❌ 搜索失败: ' + e.message;
    }
}

async function baiduLoadRoot() {
    document.getElementById('baidu-status').textContent = '加载中...';
    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/list?dir=/&num=100`);
        const data = await resp.json();
        if (data.list) {
            document.getElementById('baidu-status').textContent = `共 ${data.list.length} 个文件/文件夹`;
            renderBaiduFiles(data.list);
        }
    } catch (e) {
        document.getElementById('baidu-status').textContent = '❌ 加载失败';
    }
}

async function baiduRefresh() {
    const keyword = document.getElementById('baidu-search-input').value.trim();
    if (keyword) {
        baiduSearch();
    } else {
        baiduLoadRoot();
    }
}

function baiduLogout() {
    document.getElementById('baidu-login-section').style.display = 'block';
    document.getElementById('baidu-search-section').style.display = 'none';
    document.getElementById('baidu-status').textContent = '';
    document.getElementById('baidu-file-list').innerHTML = '';
    showToast('已退出登录');
}

function renderBaiduFiles(files) {
    const container = document.getElementById('baidu-file-list');
    if (!files || files.length === 0) {
        container.innerHTML = '<div style="text-align:center;color:#86868b;padding:20px">暂无文件</div>';
        return;
    }
    container.innerHTML = files.map(file => {
        const isDir = file.isdir === 1;
        const icon = isDir ? ' ' : getFileIcon(file.server_filename);
        const size = isDir ? '' : formatFileSize(file.size);
        const date = file.server_mtime ? new Date(file.server_mtime * 1000).toLocaleDateString() : '';

        if (isDir) {
            return `<div class="baidu-file-item" style="display:flex;align-items:center;padding:10px;border-bottom:1px solid #f0f0f0;cursor:pointer" onclick="baiduOpenDir('${file.path}')">
                <span style="font-size:20px;margin-right:10px">${icon}</span>
                <span style="flex:1;font-size:14px">${file.server_filename}</span>
                <span style="font-size:12px;color:#86868b">${date}</span>
            </div>`;
        }

        const ext = getExt(file.server_filename);
        const isMediaFlag = isMedia(ext);

        return `<div class="baidu-file-item" style="display:flex;align-items:center;padding:10px;border-bottom:1px solid #f0f0f0">
            <span style="font-size:20px;margin-right:10px">${icon}</span>
            <div style="flex:1;min-width:0">
                <div style="font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${file.server_filename}</div>
                <div style="font-size:12px;color:#86868b">${size} ${date}</div>
            </div>
            ${isMediaFlag ? `<button style="padding:6px 12px;background:#007aff;color:#fff;border:none;border-radius:6px;font-size:12px;cursor:pointer;margin-left:8px" onclick="baiduDownloadAndAdd('${file.fs_id}','${file.server_filename.replace(/'/g, "\\'")}')">添加</button>` : ''}
        </div>`;
    }).join('');
}

function getFileIcon(filename) {
    const ext = getExt(filename);
    if (isImage(ext)) return ' ';
    if (isPDF(ext)) return ' ';
    if (isAudio(ext)) return ' ';
    if (isVideo(ext)) return ' ';
    if (['txt','doc','docx'].includes(ext)) return ' ';
    return ' ';
}

function formatFileSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
    return (bytes / 1024 / 1024 / 1024).toFixed(1) + ' GB';
}

async function baiduOpenDir(dirPath) {
    document.getElementById('baidu-status').textContent = '加载中...';
    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/list?dir=${encodeURIComponent(dirPath)}&num=100`);
        const data = await resp.json();
        if (data.list) {
            document.getElementById('baidu-status').textContent = dirPath + ' (' + data.list.length + ' 项)';
            renderBaiduFiles(data.list);
        }
    } catch (e) {
        document.getElementById('baidu-status').textContent = '❌ 加载失败';
    }
}

async function baiduDownloadAndAdd(fsId, filename) {
    document.getElementById('baidu-status').textContent = '正在获取下载链接...';
    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/download?fsid=${fsId}`);
        const data = await resp.json();

        if (!data.download_url) {
            showToast('无法获取下载链接');
            return;
        }

        document.getElementById('baidu-status').textContent = '正在下载 ' + filename + '...';

        const downloadResp = await apiFetch(`${BAIDU_SERVER}/api/proxy_download?url=${encodeURIComponent(data.download_url)}&filename=${encodeURIComponent(filename)}`);
        if (!downloadResp.ok) throw new Error('下载失败');

        const blob = await downloadResp.blob();
        const ext = (filename.split('.').pop() || '').toLowerCase();
        const base64 = await blobToBase64(blob);

        const now = new Date();
        let item = homeworkList.find(i => i.title === '百度网盘导入');
        if (!item) {
            item = {
                id: generateId(),
                title: '百度网盘导入',
                teacher: '',
                deadline: null,
                notes: '从百度网盘导入',
                images: [],
                pdfs: [],
                audios: [],
                videos: [],
                category: '',
                done: false,
                createdAt: now.toISOString(),
                checkinAt: null
            };
            homeworkList.push(item);
        }

        if (isImage(ext)) {
            const compressed = await compressImage(base64, 800, 0.7);
            item.images.push(compressed);
        } else if (isPDF(ext)) {
            item.pdfs.push({ name: filename, data: base64 });
        } else if (isAudio(ext)) {
            item.audios.push({ name: filename, data: base64 });
        } else if (isVideo(ext)) {
            item.videos.push({ name: filename, data: base64 });
        } else {
            item.notes += '\n' + filename;
        }

        await saveToDB(item);
        renderList();
        updateStats();
        document.getElementById('baidu-status').textContent = '✅ ' + filename + ' 已添加';
        showToast('文件已添加到作业');
    } catch (e) {
        document.getElementById('baidu-status').textContent = '❌ 下载失败: ' + e.message;
        showToast('下载失败: ' + e.message);
    }
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// ====== 百度网盘文件夹导入 ======
let baiduCurrentDir = '/';

async function baiduImportFolder() {
    const dirPath = prompt('请输入要导入的网盘文件夹路径：\n例如：/学习资料/英语 或 /', baiduCurrentDir);
    if (!dirPath) return;

    baiduCurrentDir = dirPath;
    const progressDiv = document.getElementById('baidu-import-progress');
    const progressFill = document.getElementById('baidu-progress-fill');
    const progressText = document.getElementById('baidu-progress-text');
    progressDiv.style.display = 'block';

    try {
        progressText.textContent = '正在扫描文件夹...';
        progressFill.style.width = '0%';

        const resp = await apiFetch(`${BAIDU_SERVER}/api/list_all?dir=${encodeURIComponent(dirPath)}`);
        const data = await resp.json();

        if (data.error) {
            progressText.textContent = '❌ ' + data.error;
            return;
        }

        const files = (data.list || []).filter(f => !f.isdir);
        if (files.length === 0) {
            progressText.textContent = '文件夹为空';
            return;
        }

        const mediaFiles = files.filter(f => isMedia(getExt(f.server_filename)));

        progressText.textContent = `找到 ${mediaFiles.length} 个文件，正在添加引用...`;

        // 按父目录分组创建作业
        const groups = {};
        for (const file of mediaFiles) {
            const parentDir = file._dir || dirPath;
            if (!groups[parentDir]) groups[parentDir] = [];
            groups[parentDir].push(file);
        }

        let added = 0;
        const groupKeys = Object.keys(groups);

        for (let gi = 0; gi < groupKeys.length; gi++) {
            const groupDir = groupKeys[gi];
            const groupFiles = groups[groupDir];
            const folderName = groupDir.split('/').filter(Boolean).pop() || '网盘导入';

            const item = {
                id: generateId(),
                title: folderName,
                teacher: '',
                deadline: null,
                notes: `从百度网盘导入: ${groupDir}`,
                images: [],
                pdfs: [],
                audios: [],
                videos: [],
                category: '',
                done: false,
                createdAt: new Date().toISOString(),
                checkinAt: null
            };

            for (const file of groupFiles) {
                const ext = getExt(file.server_filename);
                const ref = {
                    name: file.server_filename,
                    baiduFsId: file.fs_id,
                    baiduPath: file.path,
                    size: file.size,
                    cached: false
                };

                if (isImage(ext)) {
                    item.images.push(ref);
                } else if (isPDF(ext)) {
                    item.pdfs.push(ref);
                } else if (isAudio(ext)) {
                    item.audios.push(ref);
                } else if (isVideo(ext)) {
                    item.videos.push(ref);
                }
                added++;
            }

            homeworkList.push(item);
            await saveToDB(item);
            progressFill.style.width = Math.round(((gi + 1) / groupKeys.length) * 100) + '%';
            progressText.textContent = `已添加 ${folderName} (${gi + 1}/${groupKeys.length})`;
        }

        renderList();
        updateStats();
        progressFill.style.width = '100%';
        progressText.textContent = `✅ 添加完成！共 ${added} 个文件引用（首次使用时自动下载）`;
        showToast(`已添加 ${added} 个文件引用`);
    } catch (e) {
        progressText.textContent = '❌ 导入失败: ' + e.message;
        showToast('导入失败: ' + e.message);
    }
}

// 从百度网盘懒加载文件（下载并缓存）
async function baiduLazyLoad(ref) {
    if (ref.cached && ref.data) return ref.data;
    if (!ref.baiduFsId) return null;

    try {
        const resp = await apiFetch(`${BAIDU_SERVER}/api/download?fsid=${ref.baiduFsId}`);
        const data = await resp.json();
        if (!data.download_url) throw new Error('无法获取下载链接');

        const downloadResp = await apiFetch(`${BAIDU_SERVER}/api/proxy_download?url=${encodeURIComponent(data.download_url)}&filename=${encodeURIComponent(ref.name)}`);
        if (!downloadResp.ok) throw new Error('下载失败');

        const blob = await downloadResp.blob();
        const base64 = await blobToBase64(blob);

        // 缓存到本地
        ref.data = base64;
        ref.cached = true;

        // 保存到 IndexedDB
        const item = homeworkList.find(i =>
            i.images.some(img => img === ref) ||
            i.pdfs.some(pdf => pdf === ref) ||
            i.audios.some(aud => aud === ref) ||
            i.videos.some(vid => vid === ref)
        );
        if (item) await saveToDB(item);

        return base64;
    } catch (e) {
        console.error('懒加载失败:', ref.name, e);
        return null;
    }
}

// 检查文件是否为百度引用
function isBaiduRef(file) {
    return file && file.baiduFsId && !file.cached;
}

// 懒加载百度文件并显示
async function baiduLazyLoadAndShow(itemId, type, index) {
    const item = homeworkList.find(i => i.id === itemId);
    if (!item) return;

    const files = type === 'image' ? item.images : type === 'pdf' ? item.pdfs : type === 'audio' ? item.audios : item.videos;
    const ref = files[index];
    if (!ref) return;

    showToast('正在从百度网盘下载...');

    const data = await baiduLazyLoad(ref);
    if (!data) {
        showToast('下载失败，请检查网络和登录状态');
        return;
    }

    // 重新渲染列表
    renderList();
    showToast('下载完成');

    // 自动打开文件
    const newIndex = files.indexOf(ref);
    if (type === 'image') {
        viewImage(homeworkList.indexOf(item), newIndex);
    } else if (type === 'pdf') {
        viewPdf(homeworkList.indexOf(item), newIndex);
    } else if (type === 'audio') {
        const player = document.querySelector(`#homework-list .homework-card[data-id="${itemId}"] audio`);
        if (player) player.play();
    }
}



// ==================== 每日打卡系统 ====================
const DAILY_DB = 'daily_db';
const DAILY_STORE = 'daily_tasks';
let dailyDb = null;

// 获取本地日期字符串
function getLocalDateStr(date) {
    const d = date || new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

let dailyCurrentDate = getLocalDateStr();

// 每日打卡 IndexedDB 初始化
function initDailyDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DAILY_DB, 1);
        request.onupgradeneeded = (e) => {
            const database = e.target.result;
            if (!database.objectStoreNames.contains(DAILY_STORE)) {
                const store = database.createObjectStore(DAILY_STORE, { keyPath: 'id' });
                store.createIndex('date', 'date', { unique: false });
            }
        };
        request.onsuccess = (e) => {
            dailyDb = e.target.result;
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

// 读取某日任务
function loadDailyTasks(date) {
    return new Promise((resolve, reject) => {
        if (!dailyDb) return resolve([]);
        const tx = dailyDb.transaction(DAILY_STORE, 'readonly');
        const store = tx.objectStore(DAILY_STORE);
        const idx = store.index('date');
        const request = idx.getAll(date);
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error);
    });
}

// 保存每日任务
function saveDailyTask(task) {
    return new Promise((resolve, reject) => {
        const tx = dailyDb.transaction(DAILY_STORE, 'readwrite');
        const store = dailyDb.objectStore(DAILY_STORE);
        const request = store.put(task);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// 删除每日任务
function deleteDailyTask(taskId) {
    return new Promise((resolve, reject) => {
        const tx = dailyDb.transaction(DAILY_STORE, 'readwrite');
        const store = dailyDb.objectStore(DAILY_STORE);
        const request = store.delete(taskId);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

// 获取某日所有日期键（用于日历标记）
function getAllDailyDates() {
    return new Promise((resolve, reject) => {
        if (!dailyDb) return resolve([]);
        const tx = dailyDb.transaction(DAILY_STORE, 'readonly');
        const store = tx.objectStore(DAILY_STORE);
        const request = store.getAll();
        request.onsuccess = () => {
            const dates = [...new Set((request.result || []).map(t => t.date))];
            resolve(dates);
        };
        request.onerror = () => reject(request.error);
    });
}

// 初始化每日打卡
async function initDaily() {
    await initDailyDB();
    renderDaily();
}

// 渲染每日打卡页面
async function renderDaily() {
    const date = dailyCurrentDate;
    const d = new Date(date + 'T00:00:00');

    // 更新日期显示
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    document.getElementById('daily-date').textContent =
        `${d.getMonth()+1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;

    // 加载任务
    const tasks = await loadDailyTasks(date);
    renderDailyList(tasks);
}

// 渲染每日任务列表
function renderDailyList(tasks) {
    const container = document.getElementById('daily-list');
    if (tasks.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon"> </div>
                <p>今天没有任务</p>
                <p style="font-size:12px;margin-top:8px">点击「添加任务」开始</p>
            </div>
        `;
        return;
    }

    // 分组：待完成 / 已完成
    const pending = tasks.filter(t => !t.done);
    const done = tasks.filter(t => t.done);

    container.innerHTML = `
        ${pending.length > 0 ? `
            <div class="daily-section-title">待完成 (${pending.length})</div>
            ${pending.map(t => dailyTaskHTML(t)).join('')}
        ` : ''}
        ${done.length > 0 ? `
            <div class="daily-section-title done">已完成 (${done.length})</div>
            ${done.map(t => dailyTaskHTML(t)).join('')}
        ` : ''}
    `;
}

// 单个任务 HTML
function dailyTaskHTML(task) {
    const reviewBadge = task.isReview ? '<span class="daily-review-badge">复习</span>' : '';

    return `
        <div class="daily-task-item ${task.done ? 'done' : ''}" data-id="${task.id}">
            <button class="daily-check-btn ${task.done ? 'checked' : ''}" onclick="dailyToggleTask('${task.id}')">
                ${task.done ? '✓' : ''}
            </button>
            <div class="daily-task-info" onclick="dailyOpenHomework('${task.homeworkId}')">
                <div class="daily-task-title">${escapeHtml(task.title)} ${reviewBadge}</div>
            </div>
            <button class="daily-remove-btn" onclick="event.stopPropagation();dailyRemoveTask('${task.id}')">X</button>
        </div>
    `;
}

// 切换任务完成状态
async function dailyToggleTask(taskId) {
    const tasks = await loadDailyTasks(dailyCurrentDate);
    const task = tasks.find(t => t.id === taskId);
    if (task) {
        task.done = !task.done;
        task.doneAt = task.done ? new Date().toISOString() : null;
        await saveDailyTask(task);
        renderDaily();
    }
}

// 打开作业详情
function dailyOpenHomework(homeworkId) {
    const idx = homeworkList.findIndex(h => h.id === homeworkId);
    if (idx >= 0) {
        switchPage('home');
        setTimeout(() => {
            document.querySelector(`.homework-card[data-id="${homeworkId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
    }
}

// 移除任务
async function dailyRemoveTask(taskId) {
    if (!confirm('确定移除此任务？')) return;
    await deleteDailyTask(taskId);
    renderDaily();
    showToast('已移除');
}

// 添加今日任务 - 弹窗选择
function dailyAddTask() {
    const modal = document.getElementById('modal-daily-add');
    if (!modal) {
        createDailyAddModal();
    }
    renderDailyAddModal();
    document.getElementById('modal-daily-add').classList.add('show');
}

function createDailyAddModal() {
    const modal = document.createElement('div');
    modal.id = 'modal-daily-add';
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content" style="max-height:80vh;display:flex;flex-direction:column">
            <div class="modal-header">
                <h3>添加任务到今日</h3>
                <button class="modal-close" onclick="closeModal('modal-daily-add')">&times;</button>
            </div>
            <div style="flex:1;overflow-y:auto">
                <input type="text" class="form-input" placeholder="搜索作业..." id="daily-add-search" oninput="renderDailyAddList()">
                <div id="daily-add-list" class="homework-list" style="margin-top:8px"></div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
}

async function renderDailyAddModal() {
    const tasks = await loadDailyTasks(dailyCurrentDate);
    const existingIds = new Set(tasks.map(t => t.homeworkId));
    const search = (document.getElementById('daily-add-search')?.value || '').toLowerCase();
    const container = document.getElementById('daily-add-list');

    let list = homeworkList.filter(h => !existingIds.has(h.id));
    if (search) {
        list = list.filter(h => (h.title || '').toLowerCase().includes(search));
    }

    if (list.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>没有可添加的作业</p></div>';
        return;
    }

    container.innerHTML = list.map(h => {
        const type = getHomeworkType(h);
        const typeIcons = { image: ' ', pdf: ' ', audio: ' ', video: ' ' };
        return `
            <div class="homework-card" onclick="dailyAddHomework('${h.id}')">
                <div class="homework-title">${escapeHtml(h.title)}</div>
                <div class="homework-meta">${typeIcons[type] || ' '} ${type === 'image' ? h.images?.length || 0 : type === 'pdf' ? h.pdfs?.length || 0 : type === 'audio' ? h.audios?.length || 0 : h.videos?.length || 0}个文件</div>
            </div>
        `;
    }).join('');
}

function getHomeworkType(h) {
    if (h.category) return h.category;
    if (h.videos && h.videos.length > 0) return 'video';
    if (h.audios && h.audios.length > 0) return 'audio';
    if (h.pdfs && h.pdfs.length > 0) return 'pdf';
    return 'image';
}

async function dailyAddHomework(homeworkId) {
    const h = homeworkList.find(i => i.id === homeworkId);
    if (!h) return;

    const type = getHomeworkType(h);
    const fileCount = type === 'image' ? (h.images?.length || 0) :
                      type === 'pdf' ? (h.pdfs?.length || 0) :
                      type === 'audio' ? (h.audios?.length || 0) :
                      (h.videos?.length || 0);

    const task = {
        id: generateId(),
        date: dailyCurrentDate,
        homeworkId: h.id,
        title: h.title,
        type: type,
        fileCount: fileCount,
        done: false,
        isReview: false,
        createdAt: new Date().toISOString()
    };

    await saveDailyTask(task);
    renderDailyAddModal();
    renderDaily();
    showToast('已添加到今日任务');
}

// 自动填充 - 将所有未完成作业加入今日
async function dailyAutoFill() {
    const existingTasks = await loadDailyTasks(dailyCurrentDate);
    const existingIds = new Set(existingTasks.map(t => t.homeworkId));

    let added = 0;
    for (const h of homeworkList) {
        if (existingIds.has(h.id)) continue;

        const type = getHomeworkType(h);
        const fileCount = type === 'image' ? (h.images?.length || 0) :
                          type === 'pdf' ? (h.pdfs?.length || 0) :
                          type === 'audio' ? (h.audios?.length || 0) :
                          (h.videos?.length || 0);

        const task = {
            id: generateId(),
            date: dailyCurrentDate,
            homeworkId: h.id,
            title: h.title,
            type: type,
            fileCount: fileCount,
            done: false,
            isReview: false,
            createdAt: new Date().toISOString()
        };

        await saveDailyTask(task);
        added++;
    }

    renderDaily();
    showToast(`已添加 ${added} 个任务`);
}

// 自动添加复习任务（基于学习日期）
async function dailyAutoAddReview() {
    const today = getLocalDateStr();
    const tasks = await loadDailyTasks(today);
    const existingReviewIds = new Set(
        tasks.filter(t => t.isReview).map(t => t.homeworkId)
    );

    // 复习间隔：1天、3天、7天、15天、30天
    const reviewIntervals = [1, 3, 7, 15, 30];
    let added = 0;

    for (const h of homeworkList) {
        if (existingReviewIds.has(h.id)) continue;
        if (!h.createdAt) continue;

        const created = new Date(h.createdAt);
        const now = new Date();
        const daysSince = Math.floor((now - created) / (1000 * 60 * 60 * 24));

        for (const interval of reviewIntervals) {
            if (daysSince === interval) {
                const type = getHomeworkType(h);
                const fileCount = type === 'image' ? (h.images?.length || 0) :
                                  type === 'pdf' ? (h.pdfs?.length || 0) :
                                  type === 'audio' ? (h.audios?.length || 0) :
                                  (h.videos?.length || 0);

                const task = {
                    id: generateId(),
                    date: today,
                    homeworkId: h.id,
                    title: h.title,
                    type: type,
                    fileCount: fileCount,
                    done: false,
                    isReview: true,
                    reviewDay: interval,
                    createdAt: new Date().toISOString()
                };

                await saveDailyTask(task);
                added++;
                break;
            }
        }
    }

    if (added > 0) {
        renderDaily();
        showToast(`自动添加了 ${added} 个复习任务`);
    }
}

// 日期导航
function dailyPrev() {
    const [y, m, d] = dailyCurrentDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d - 1);
    dailyCurrentDate = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
    renderDaily();
}

function dailyNext() {
    const [y, m, d] = dailyCurrentDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d + 1);
    dailyCurrentDate = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
    renderDaily();
}

function dailyToday() {
    const now = new Date();
    dailyCurrentDate = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    renderDaily();
}

function dailySelectDate(dateStr) {
    dailyCurrentDate = dateStr;
    renderDaily();
}

function dailyPickDate() {
    const input = document.createElement('input');
    input.type = 'date';
    input.value = dailyCurrentDate;
    input.onchange = () => {
        if (input.value) {
            dailyCurrentDate = input.value;
            renderDaily();
        }
    };
    input.click();
}


