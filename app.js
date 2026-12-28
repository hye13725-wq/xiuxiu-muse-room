import { MuseRoomScene } from './scene.js';

const container = document.getElementById('canvas-container');
const dateEl = document.getElementById('date-text');
const clockEl = document.getElementById('clock-text');
const weatherEl = document.getElementById('weather-text');
const statusDot = document.getElementById('status-dot');
const profileStatusText = document.getElementById('profile-status-text');

const cardDot = document.getElementById('card-dot');
const cardBadge = document.getElementById('card-badge');
const cardTitle = document.getElementById('card-title');
const cardDesc = document.getElementById('card-desc');
const progressTrack = document.getElementById('progress-track');
const progressBar = document.getElementById('progress-bar');
const cardActions = document.getElementById('card-actions');
const activityLogEl = document.getElementById('activity-log');
const chairInteractBtn = document.getElementById('chair-interact-btn');
const chairInteractLabel = document.getElementById('chair-interact-label');
const sofaInteractBtn = document.getElementById('sofa-interact-btn');
const sofaInteractLabel = document.getElementById('sofa-interact-label');
const bedInteractBtn = document.getElementById('bed-interact-btn');
const bedInteractLabel = document.getElementById('bed-interact-label');

// Modals
const taskModal = document.getElementById('task-modal');
const resultModal = document.getElementById('result-modal');
const menuModal = document.getElementById('menu-modal');
const taskForm = document.getElementById('task-form');
const taskInput = document.getElementById('task-input');
const resultContent = document.getElementById('result-content');

let activeTaskTimer = null;
let currentTaskTitle = '帮我整理本周产品灵感，输出一份设计方案';
let currentResultHtml = '';

const lightingModes = [
  { key: 'day', weather: '11°C ☀️', label: '晴朗白天' },
  { key: 'dusk', weather: '14°C 🌇', label: '温暖黄昏' },
  { key: 'night', weather: '8°C 🌙', label: '深夜台灯' },
];
let lightingIdx = 0;

const statesOrder = ['working', 'vinyl', 'sofa'];

function formatTime(d = new Date()) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function updateClock() {
  const now = new Date();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  dateEl.textContent = `${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')} ${days[now.getDay()]}`;
  clockEl.textContent = formatTime(now);
}
updateClock();
setInterval(updateClock, 15000);

const logs = [
  { time: '12:00', text: '听着黑胶唱片放松心情' },
  { time: '14:00', text: '在书桌前整理产品灵感与框架' },
];

function addLog(text) {
  logs.push({ time: formatTime(), text });
  if (logs.length > 4) logs.shift();
  renderLogs();
}

function renderLogs() {
  activityLogEl.innerHTML = logs
    .map(
      (item) =>
        `<div class="log-item"><span class="log-time">${item.time}</span><span>${item.text}</span></div>`
    )
    .join('');
  activityLogEl.scrollTop = activityLogEl.scrollHeight;
}

// Initialize 3D Scene
const room = new MuseRoomScene(container, {
  onModelLoading() {
    addLog('正在加载你的自定义 3D 角色模型…');
  },
  onModelLoaded(clipNames = []) {
    const suffix = clipNames.length ? `（已载入 ${clipNames.length} 套骨骼动画）` : '';
    addLog(`自定义 3D 角色模型已就位 ✓${suffix}`);
  },
  onModelError() {
    addLog('自定义模型加载失败，已保留默认袖袖');
  },
  onUpdateChairPrompt(sx, sy, isSeated, isVisible) {
    chairInteractBtn.style.left = `${sx}px`;
    chairInteractBtn.style.top = `${sy}px`;
    chairInteractBtn.classList.toggle('seated', isSeated);
    chairInteractBtn.classList.toggle('visible', isVisible);
    chairInteractLabel.textContent = isSeated ? '起身离开' : '坐上椅子';
  },
  onUpdateSofaPrompt(sx, sy, isSeated, isVisible) {
    sofaInteractBtn.style.left = `${sx}px`;
    sofaInteractBtn.style.top = `${sy}px`;
    sofaInteractBtn.classList.toggle('seated', isSeated);
    sofaInteractBtn.classList.toggle('visible', isVisible);
    sofaInteractLabel.textContent = isSeated ? '合书起身' : '坐沙发看书';
  },
  onUpdateBedPrompt(sx, sy, isLying, isVisible) {
    bedInteractBtn.style.left = `${sx}px`;
    bedInteractBtn.style.top = `${sy}px`;
    bedInteractBtn.classList.toggle('seated', isLying);
    bedInteractBtn.classList.toggle('visible', isVisible);
    bedInteractLabel.textContent = isLying ? '起床离开' : '躺到床上';
  },
  onChairStateChange(isSeated) {
    chairInteractBtn.classList.toggle('seated', isSeated);
    chairInteractLabel.textContent = isSeated ? '起身离开' : '坐上椅子';
  },
  onInteract(type, label, point) {
    if (type === 'chair') {
      if (room.isSeatedOnChair) {
        room.standUpFromChair();
        profileStatusText.textContent = '原地待命中';
        addLog('从椅子上起身站到了旁边');
      } else {
        setMuseActivity('working', true);
      }
      return;
    }
    if (type === 'floor' && point) {
      room.walkToPoint(point);
      profileStatusText.textContent = '散步移动中';
      addLog('正在走向你点击的位置');
      return;
    }
    if (type === 'lamp') {
      const isOn = room.toggleLamp();
      addLog(isOn ? '打开了沙发旁的温暖落地灯' : '关闭了落地灯');
      return;
    }
    if (type === 'muse') {
      room.pingMuse();
      addLog('戳了戳袖袖，它开心地跳了一下');
      return;
    }
    if (type === 'working' || type === 'vinyl' || type === 'sofa' || type === 'bed') {
      setMuseActivity(type, true);
    }
  },
});

function setCardUI({ mode, badge, title, desc, progress = null, showActions = false }) {
  cardDot.className = `card-badge-dot ${mode}`;
  statusDot.className = `status-dot ${mode}`;
  cardBadge.textContent = badge;
  cardTitle.textContent = title;
  cardDesc.textContent = desc;

  if (progress === null) {
    progressTrack.hidden = true;
  } else {
    progressTrack.hidden = false;
    progressBar.style.width = `${progress}%`;
  }
  cardActions.hidden = !showActions;
}

function setMuseActivity(stateKey, fromClick = false) {
  if (activeTaskTimer) {
    clearInterval(activeTaskTimer);
    activeTaskTimer = null;
  }
  room.setState(stateKey);

  if (stateKey === 'working') {
    profileStatusText.textContent = '书桌工作中';
    setCardUI({
      mode: 'working',
      badge: '袖袖 专注模式',
      title: '正在书桌前整理思路与文档',
      desc: '点击下方「派发任务」，可以给它安排新的工作目标。',
    });
    if (fromClick) addLog('回到书桌前继续专注工作');
  } else if (stateKey === 'vinyl') {
    profileStatusText.textContent = '听黑胶放松中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 正在听唱片',
      title: '「Lo-Fi Concrete Morning」正在播放',
      desc: '跟着黑胶节拍轻轻摇摆，随时可以派发新任务唤醒它。',
    });
    if (fromClick) addLog('走到黑胶机旁听唱片放松心情');
  } else if (stateKey === 'sofa') {
    profileStatusText.textContent = '沙发看书中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 正在沙发看书',
      title: '捧着书安静阅读中…',
      desc: '点击「合书起身」（或按 E）离开沙发，也可以派发新任务。',
    });
    if (fromClick) addLog('坐到黑色沙发上捧起书安静阅读');
  } else if (stateKey === 'bed') {
    profileStatusText.textContent = '盖被休息中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 正在床上盖被休息',
      title: '脱掉靴子钻进被窝，只露个小脑袋…',
      desc: '点击「起床离开」（或按 R）穿鞋起身，也可以随时派发新任务。',
    });
    if (fromClick) addLog('脱掉靴子放好，钻进被窝盖好被子休息');
  }
}

function dispatchTask(taskText) {
  if (activeTaskTimer) clearInterval(activeTaskTimer);
  currentTaskTitle = taskText.trim();
  room.setState('working');
  profileStatusText.textContent = '执行任务中';

  addLog(`收到新任务，开始处理「${currentTaskTitle.slice(0, 14)}${currentTaskTitle.length > 14 ? '…' : ''}」`);

  let pct = 12;
  setCardUI({
    mode: 'working',
    badge: '你给袖袖 派发了任务',
    title: `「${currentTaskTitle}」`,
    desc: '收到！袖袖 立刻在书桌前开始整理框架...',
    progress: pct,
    showActions: false,
  });

  const steps = [
    { at: 40, desc: '正在拆解核心要点并检索相关参考资料...' },
    { at: 72, desc: '正在润色结构与可执行清单，即将完成...' },
  ];

  activeTaskTimer = setInterval(() => {
    pct += 14;
    if (pct >= 100) {
      clearInterval(activeTaskTimer);
      activeTaskTimer = null;
      completeTask(currentTaskTitle);
      return;
    }
    const matched = steps.find((s) => pct >= s.at && pct < s.at + 16);
    setCardUI({
      mode: 'working',
      badge: '你给袖袖 派发了任务',
      title: `「${currentTaskTitle}」`,
      desc: matched ? matched.desc : cardDesc.textContent,
      progress: pct,
      showActions: false,
    });
  }, 800);
}

function completeTask(title) {
  room.setState('completed');
  profileStatusText.textContent = '任务已完成 ✓';

  currentResultHtml = `
    <p><strong>《${title}》已完成整理</strong></p>
    <ul>
      <li><strong>核心方向 01：</strong>明确目标场景与最小可交付闭环，先跑通核心体验再迭代细节。</li>
      <li><strong>核心方向 02：</strong>结合视觉反馈与实时状态同步，让过程本身具备低打扰的陪伴感。</li>
      <li><strong>实践清单：</strong>搭建基础原型 → 校验比例与交互手感 → 接入真实数据流与自动化回调。</li>
    </ul>
  `;

  setCardUI({
    mode: 'done',
    badge: '任务已完成 ✓',
    title: `《${title}》已整理完毕`,
    desc: '包含 3 个核心方向与实践清单，随时可以查看！',
    progress: null,
    showActions: true,
  });
  addLog('任务已完成 ✓ 正看着你等待下一步');
}

function cycleLighting(targetKey) {
  if (targetKey) {
    const idx = lightingModes.findIndex((m) => m.key === targetKey);
    if (idx >= 0) lightingIdx = idx;
  } else {
    lightingIdx = (lightingIdx + 1) % lightingModes.length;
  }
  const mode = lightingModes[lightingIdx];
  room.setLightingMode(mode.key);
  weatherEl.textContent = mode.weather;
  addLog(`场景光影已切换为「${mode.label}」`);
}

// Chair floating interactive button (only triggers when near chair or seated!)
chairInteractBtn.addEventListener('click', () => {
  if (!room.isNearChair) return;
  if (room.isSeatedOnChair) {
    room.standUpFromChair();
    profileStatusText.textContent = '原地待命中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 自由活动',
      title: '已从椅子起身',
      desc: '点击地板任意位置带她散步，靠近椅子按 F、靠近沙发按 E 即可交互。',
    });
    addLog('从椅子上起身站到了旁边');
  } else {
    setMuseActivity('working', true);
  }
});

// Sofa floating interactive button (only triggers when near sofa or seated!)
sofaInteractBtn.addEventListener('click', () => {
  if (!room.isNearSofa) return;
  if (room.isSeatedOnSofa) {
    room.standUpFromSofa();
    profileStatusText.textContent = '原地待命中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 自由活动',
      title: '已合上书本起身',
      desc: '点击地板任意位置带她散步，靠近沙发按 E 可继续看书，靠近椅子按 F 坐下。',
    });
    addLog('合上书本从沙发上起身');
  } else {
    setMuseActivity('sofa', true);
  }
});

// Bed floating interactive button (only triggers when near bed or lying on it!)
bedInteractBtn.addEventListener('click', () => {
  if (!room.isNearBed) return;
  if (room.isLyingOnBed) {
    room.getUpFromBed();
    profileStatusText.textContent = '原地待命中';
    setCardUI({
      mode: 'idle',
      badge: '袖袖 自由活动',
      title: '已从床上起身',
      desc: '点击地板任意位置带她散步，靠近床边按 R 躺下，靠近椅子按 F、沙发按 E。',
    });
    addLog('从床上起身站到了床边');
  } else {
    setMuseActivity('bed', true);
  }
});

window.addEventListener('keydown', (e) => {
  if (!taskModal.hidden || !resultModal.hidden || !menuModal.hidden) return;
  const key = e.key.toLowerCase();
  if (key === 'f' && room.isNearChair) {
    chairInteractBtn.click();
  } else if (key === 'e' && room.isNearSofa) {
    sofaInteractBtn.click();
  } else if (key === 'r' && room.isNearBed) {
    bedInteractBtn.click();
  }
});

// Wire UI Buttons
document.getElementById('tool-dispatch').addEventListener('click', () => {
  taskModal.hidden = false;
  taskInput.focus();
});

document.getElementById('btn-new-task-inline').addEventListener('click', () => {
  taskModal.hidden = false;
  taskInput.focus();
});

document.getElementById('tool-state').addEventListener('click', () => {
  const curIdx = statesOrder.indexOf(room.state);
  const nextState = statesOrder[(curIdx + 1) % statesOrder.length];
  setMuseActivity(nextState, true);
});

document.getElementById('tool-light').addEventListener('click', () => cycleLighting());
document.getElementById('btn-lighting-top').addEventListener('click', () => cycleLighting());

document.getElementById('tool-camera').addEventListener('click', () => room.resetCamera());
document.getElementById('btn-reset-top').addEventListener('click', () => room.resetCamera());

document.getElementById('btn-ping-muse').addEventListener('click', () => {
  room.pingMuse();
  addLog('和袖袖 打了个招呼');
});

document.getElementById('btn-view-result').addEventListener('click', () => {
  resultContent.innerHTML = currentResultHtml;
  resultModal.hidden = false;
});

document.getElementById('btn-menu').addEventListener('click', () => {
  menuModal.hidden = false;
});

// Close modals
document.getElementById('close-task-modal').addEventListener('click', () => (taskModal.hidden = true));
document.getElementById('close-result-modal').addEventListener('click', () => (resultModal.hidden = true));
document.getElementById('close-result-ok').addEventListener('click', () => (resultModal.hidden = true));
document.getElementById('close-menu-modal').addEventListener('click', () => (menuModal.hidden = true));

[taskModal, resultModal, menuModal].forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  });
});

// Preset chips
document.querySelectorAll('.chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    taskInput.value = btn.dataset.task;
    taskInput.focus();
  });
});

taskForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = taskInput.value.trim();
  if (!val) return;
  taskModal.hidden = true;
  taskInput.value = '';
  dispatchTask(val);
});

// Menu actions
document.querySelectorAll('.menu-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    const [group, val] = btn.dataset.action.split(':');
    menuModal.hidden = true;
    if (group === 'state') setMuseActivity(val, true);
    if (group === 'light') cycleLighting(val);
    if (group === 'lamp') {
      const isOn = room.toggleLamp();
      addLog(isOn ? '打开了落地灯' : '关闭了落地灯');
    }
    if (group === 'camera') room.resetCamera();
    if (group === 'model' && val === 'rotate') {
      room.rotateCustomModel(Math.PI / 2);
      addLog('已将角色模型朝向旋转 90°');
    }
  });
});

// Expose clean integration API for Meta Muse Space / external hooks
window.XiuXiuRoom = {
  room,
  dispatchTask,
  completeTask,
  setState: (state) => setMuseActivity(state, true),
  sitOnChair: () => room.sitOnChair(),
  sitOnSofa: () => room.sitOnSofa(),
  lieOnBed: () => room.lieOnBed(),
  setLighting: (mode) => cycleLighting(mode),
};

// Kick off initial demo task on load (just like the video!)
renderLogs();
setTimeout(() => {
  dispatchTask(currentTaskTitle);
}, 500);
