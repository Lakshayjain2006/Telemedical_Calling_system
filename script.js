/* ============================================================
   MedConnect — Rural Telemedicine Platform
   Script: P2P Video + Chat + Controls (PeerJS)
   ============================================================ */

// ─── State ────────────────────────────────────────────────────
const peer = new Peer();            // PeerJS instance
let localStream   = null;           // local camera/mic stream
let activeCall    = null;           // current active call object
let dataConn      = null;           // PeerJS data connection (chat)
let pendingCall   = null;           // incoming call waiting for user action
let isMuted       = false;
let isCamOff      = false;
let callTimer     = null;
let callSeconds   = 0;
let unreadCount   = 0;
let isChatOpen    = false;

// ─── DOM References ───────────────────────────────────────────
const myIdDisplay       = document.getElementById('my-id');
const connStatus        = document.getElementById('connection-status');
const camStatusEl       = document.getElementById('cam-status');
const localPreview      = document.getElementById('local-preview');
const localVideo        = document.getElementById('local-video');
const remoteVideo       = document.getElementById('remote-video');
const remotePeerDisplay = document.getElementById('remote-peer-display');
const callStatusMsg     = document.getElementById('call-status-msg');
const callDuration      = document.getElementById('call-duration');
const chatPanel         = document.getElementById('chat-panel');
const chatMessages      = document.getElementById('chat-messages');
const chatUnread        = document.getElementById('chat-unread');
const incomingModal     = document.getElementById('incoming-call-modal');
const callerIdDisplay   = document.getElementById('caller-id-display');
const muteBtn           = document.getElementById('mute-btn');
const camBtn            = document.getElementById('cam-btn');
const copyFeedback      = document.getElementById('copy-feedback');
const lobbyScreen       = document.getElementById('lobby-screen');
const callScreen        = document.getElementById('call-screen');
const toastEl           = document.getElementById('toast');

// ─── 1. Get Camera & Microphone ───────────────────────────────
navigator.mediaDevices.getUserMedia({ video: true, audio: true })
    .then(stream => {
        localStream = stream;
        localPreview.srcObject = stream;
        localVideo.srcObject   = stream;
        if (camStatusEl) camStatusEl.style.opacity = 0;
        setTimeout(() => camStatusEl.style.display = 'none', 500);
    })
    .catch(err => {
        console.error('Media error:', err);
        showToast('⚠️ Camera/mic access denied. Video may not work.');
        if (camStatusEl) camStatusEl.textContent = '⚠️ Camera access denied';
    });

// ─── 2. Peer Open ─────────────────────────────────────────────
peer.on('open', id => {
    myIdDisplay.textContent = id;
    connStatus.classList.remove('disconnected');
    connStatus.classList.add('connected');
    showToast('✅ Connected to network');
});

// ─── 3. Peer Error ────────────────────────────────────────────
peer.on('error', err => {
    console.error('Peer error:', err);
    const msg = err.type === 'peer-unavailable'
        ? '❌ That ID is not online. Check the ID and try again.'
        : `Connection error: ${err.type}`;
    setCallStatus(msg, 'error');
    showToast(msg);
    resetCallBtn();
});

// ─── 4. Answer Incoming Video Calls ──────────────────────────
peer.on('call', incomingCall => {
    pendingCall = incomingCall;
    callerIdDisplay.textContent = `From: ${incomingCall.peer}`;
    incomingModal.classList.remove('hidden');
});

// ─── 5. Answer Incoming Data Connections (Chat) ───────────────
peer.on('connection', conn => {
    setupDataConnection(conn);
});

/* ================================================================
   PUBLIC FUNCTIONS (called from HTML onclick)
   ================================================================ */

// ─── Call Peer ────────────────────────────────────────────────
function callPeer() {
    const remoteId = document.getElementById('remote-id').value.trim();
    if (!remoteId) {
        setCallStatus('⚠️ Please enter a valid ID first.', 'error');
        return;
    }
    if (!localStream) {
        setCallStatus('⚠️ Camera not ready yet. Please wait.', 'error');
        return;
    }

    setCallStatus('📡 Connecting to ' + remoteId + '...', '');
    disableCallBtn();

    // Open data channel for chat
    const conn = peer.connect(remoteId);
    setupDataConnection(conn);

    // Make the video call
    const call = peer.call(remoteId, localStream);
    call.on('stream', remoteStream => {
        activeCall = call;
        remotePeerDisplay.textContent = remoteId;
        remoteVideo.srcObject = remoteStream;
        showCallScreen();
        startTimer();
    });

    call.on('close', () => handleCallEnd());
    call.on('error', err => {
        console.error('Call error:', err);
        setCallStatus('❌ Call failed: ' + err.message, 'error');
        resetCallBtn();
    });

    activeCall = call;
}

// ─── Accept Incoming Call ─────────────────────────────────────
function acceptCall() {
    if (!pendingCall) return;
    incomingModal.classList.add('hidden');

    if (!localStream) {
        showToast('⚠️ Camera not ready. Attempting to answer anyway...');
    }

    pendingCall.answer(localStream || new MediaStream());
    activeCall = pendingCall;
    pendingCall = null;

    remotePeerDisplay.textContent = activeCall.peer;

    activeCall.on('stream', remoteStream => {
        remoteVideo.srcObject = remoteStream;
        showCallScreen();
        startTimer();
    });

    activeCall.on('close', () => handleCallEnd());
}

// ─── Reject Incoming Call ─────────────────────────────────────
function rejectCall() {
    if (pendingCall) {
        pendingCall.close();
        pendingCall = null;
    }
    incomingModal.classList.add('hidden');
    showToast('📵 Call declined');
}

// ─── End Call ─────────────────────────────────────────────────
function endCall() {
    if (activeCall) { activeCall.close(); }
    if (dataConn)   { dataConn.close();   }
    handleCallEnd();
}

// ─── Toggle Mute ──────────────────────────────────────────────
function toggleMute() {
    if (!localStream) return;
    isMuted = !isMuted;
    localStream.getAudioTracks().forEach(t => t.enabled = !isMuted);
    muteBtn.classList.toggle('muted', isMuted);

    const icon = document.getElementById('mic-icon');
    if (isMuted) {
        icon.innerHTML = `
          <line x1="1" y1="1" x2="23" y2="23"/>
          <path d="M9 9v3a3 3 0 005.12 2.12M15 9.34V4a3 3 0 00-5.94-.6"/>
          <path d="M17 16.95A7 7 0 015 12v-2m14 0v2a7 7 0 01-.11 1.23"/>
          <line x1="12" y1="19" x2="12" y2="23"/>
          <line x1="8" y1="23" x2="16" y2="23"/>`;
    } else {
        icon.innerHTML = `
          <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z"/>
          <path d="M19 10v2a7 7 0 01-14 0v-2"/>
          <line x1="12" y1="19" x2="12" y2="23"/>
          <line x1="8" y1="23" x2="16" y2="23"/>`;
    }
    showToast(isMuted ? '🔇 Microphone muted' : '🎤 Microphone on');
}

// ─── Toggle Camera ────────────────────────────────────────────
function toggleCamera() {
    if (!localStream) return;
    isCamOff = !isCamOff;
    localStream.getVideoTracks().forEach(t => t.enabled = !isCamOff);
    camBtn.classList.toggle('cam-off', isCamOff);

    const icon = document.getElementById('cam-icon');
    if (isCamOff) {
        icon.innerHTML = `
          <line x1="1" y1="1" x2="23" y2="23"/>
          <path d="M21 21H3a2 2 0 01-2-2V8a2 2 0 012-2h3m3-3h6l2 3h4a2 2 0 012 2v9.34"/>
          <line x1="1" y1="1" x2="23" y2="23"/>`;
    } else {
        icon.innerHTML = `
          <polygon points="23 7 16 12 23 17 23 7"/>
          <rect x="1" y="5" width="15" height="14" rx="2"/>`;
    }
    showToast(isCamOff ? '📷 Camera off' : '📷 Camera on');
}

// ─── Toggle Chat ──────────────────────────────────────────────
function toggleChat() {
    isChatOpen = !isChatOpen;
    chatPanel.classList.toggle('hidden', !isChatOpen);
    if (isChatOpen) {
        unreadCount = 0;
        chatUnread.classList.add('hidden');
        scrollChat();
    }
}

// ─── Send Chat Message ────────────────────────────────────────
function sendMessage() {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text) return;

    appendMessage(text, true);
    if (dataConn && dataConn.open) {
        dataConn.send({ type: 'chat', text });
    } else {
        showToast('⚠️ Chat not connected yet');
    }
    input.value = '';
}

function handleChatKey(e) {
    if (e.key === 'Enter') sendMessage();
}

// ─── Copy My ID ───────────────────────────────────────────────
function copyMyId() {
    const id = myIdDisplay.textContent;
    if (!id || id === 'Connecting...') return;
    navigator.clipboard.writeText(id).then(() => {
        copyFeedback.classList.remove('hidden');
        setTimeout(() => copyFeedback.classList.add('hidden'), 2500);
    });
}

/* ================================================================
   INTERNAL HELPERS
   ================================================================ */

function showCallScreen() {
    lobbyScreen.classList.remove('active');
    lobbyScreen.classList.add('hidden');
    callScreen.classList.remove('hidden');
    callScreen.classList.add('active');
}

function showLobbyScreen() {
    callScreen.classList.remove('active');
    callScreen.classList.add('hidden');
    lobbyScreen.classList.remove('hidden');
    lobbyScreen.classList.add('active');
}

function handleCallEnd() {
    stopTimer();
    activeCall = null;
    dataConn = null;
    isMuted = false;
    isCamOff = false;
    isChatOpen = false;
    unreadCount = 0;

    // Reset chat panel
    chatMessages.innerHTML = '';
    chatPanel.classList.add('hidden');
    chatUnread.classList.add('hidden');
    chatUnread.textContent = '0';

    // Reset video elements
    remoteVideo.srcObject = null;

    showLobbyScreen();
    setCallStatus('', '');
    resetCallBtn();
    showToast('📵 Consultation ended');
}

function setupDataConnection(conn) {
    dataConn = conn;
    conn.on('open', () => console.log('Data channel open'));
    conn.on('data', data => {
        if (data.type === 'chat') {
            appendMessage(data.text, false);
            if (!isChatOpen) {
                unreadCount++;
                chatUnread.textContent = unreadCount;
                chatUnread.classList.remove('hidden');
            }
        }
    });
    conn.on('close', () => console.log('Data channel closed'));
}

function appendMessage(text, mine) {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const div = document.createElement('div');
    div.className = `chat-msg ${mine ? 'mine' : 'theirs'}`;
    div.innerHTML = `
        <div class="msg-text">${escapeHtml(text)}</div>
        <div class="msg-meta">${mine ? 'You' : 'Remote'} · ${now}</div>
    `;
    chatMessages.appendChild(div);
    scrollChat();
}

function scrollChat() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function escapeHtml(str) {
    return str.replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function startTimer() {
    callSeconds = 0;
    callTimer = setInterval(() => {
        callSeconds++;
        const m = String(Math.floor(callSeconds / 60)).padStart(2, '0');
        const s = String(callSeconds % 60).padStart(2, '0');
        callDuration.textContent = `${m}:${s}`;
    }, 1000);
}

function stopTimer() {
    if (callTimer) clearInterval(callTimer);
    callTimer = null;
    callSeconds = 0;
    callDuration.textContent = '00:00';
}

function setCallStatus(msg, type) {
    if (!msg) {
        callStatusMsg.classList.add('hidden');
        return;
    }
    callStatusMsg.textContent = msg;
    callStatusMsg.className = 'call-status-msg' + (type === 'error' ? ' error' : '');
    callStatusMsg.classList.remove('hidden');
}

function disableCallBtn() {
    const btn = document.getElementById('call-btn');
    btn.disabled = true;
    btn.innerHTML = `<span style="display:flex;align-items:center;gap:8px">
        <svg style="animation:spin 1s linear infinite;width:18px;height:18px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
        Connecting...
    </span>`;
}

function resetCallBtn() {
    const btn = document.getElementById('call-btn');
    btn.disabled = false;
    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg> Start Video Consultation`;
}

let toastTimeout;
function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

// CSS spin keyframe (injected once)
const style = document.createElement('style');
style.textContent = '@keyframes spin { to { transform: rotate(360deg); } }';
document.head.appendChild(style);