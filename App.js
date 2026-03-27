// 全域狀態
const globalZhDict = {};
let playerDeck = [];
let drawnTypes = new Set();
let isBattling = false;

// DOM 元素
const uiStatus = document.getElementById('status-msg');
const drawBtn = document.getElementById('draw-btn');
const phase1 = document.getElementById('phase1');
const phase2 = document.getElementById('phase2');
const carousel = document.getElementById('carousel');
const battleLog = document.getElementById('battle-log');
const playerSlot = document.getElementById('player-slot');
const oppSlot = document.getElementById('opp-slot');

// ==========================================
// 1. 初始化與 GraphQL 預載入
// ==========================================
window.onload = async () => {
  await initGame();
};

async function initGame() {
  try {
    // 透過 GraphQL 一次性抓取中文名稱 (language_id 4 繁中, 12 簡中)
    const query = `
      query {
        pokemon_v2_pokemonspeciesname(where: {language_id: {_in: [4, 12]}}) {
          pokemon_species_id
          name
          language_id
        }
      }
    `;

    const response = await fetch('https://beta.pokeapi.co/graphql/v1beta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });

    const { data } = await response.json();
    
    // 整理字典：優先寫入簡中，若有繁中則覆蓋（確保繁中優先）
    data.pokemon_v2_pokemonspeciesname.forEach(item => {
      const id = item.pokemon_species_id;
      if (!globalZhDict[id] || item.language_id === 4) {
        globalZhDict[id] = item.name;
      }
    });

    uiStatus.textContent = "圖鑑載入完成！請抽卡。";
    drawBtn.disabled = false;
    drawBtn.addEventListener('click', drawCardsPhase);
    
    setupCarouselDrag(); // 初始化 3D 拖曳事件
  } catch (err) {
    uiStatus.textContent = "載入圖鑑失敗，請重整頁面。";
    console.error(err);
  }
}

// ==========================================
// 2. 抽卡與 3D 渲染邏輯
// ==========================================
async function drawCardsPhase() {
  uiStatus.textContent = "正在招募寶可夢...";
  drawBtn.disabled = true;
  carousel.innerHTML = "";
  playerDeck = [];
  drawnTypes.clear();
  phase2.style.display = 'none';
  phase1.style.display = 'flex';

  while (playerDeck.length < 5) {
    const id = Math.floor(Math.random() * 1025) + 1;
    const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}`);
    const data = await res.json();
    
    // 檢查屬性是否重複
    const types = data.types.map(t => t.type.name);
    const hasDuplicateType = types.some(type => drawnTypes.has(type));
    
    if (hasDuplicateType) continue; // 重複則重抽

    // 紀錄新屬性
    types.forEach(type => drawnTypes.add(type));
    
    const hpStat = data.stats.find(s => s.stat.name === 'hp').base_stat * 3;
    const atkStat = data.stats.find(s => s.stat.name === 'attack').base_stat;
    
    playerDeck.push({
      id: data.id,
      engName: data.name,
      zhName: globalZhDict[data.id] || data.name,
      types: types,
      hp: hpStat,
      maxHp: hpStat,
      atk: atkStat,
      img: data.sprites.other['official-artwork'].front_default || data.sprites.front_default
    });
  }

  renderCarousel();
  uiStatus.textContent = "左右滑動選擇你的出戰寶可夢！";
}

function renderCarousel() {
  carousel.innerHTML = "";
  const angle = 360 / playerDeck.length;
  // translateZ 距離計算：讓 5 張卡牌剛好圍成一個圓
  const tz = Math.round(220 / (2 * Math.tan(Math.PI / playerDeck.length))) + 40; 

  playerDeck.forEach((pkmn, index) => {
    const cardEl = document.createElement('div');
    cardEl.className = 'card';
    cardEl.style.transform = `rotateY(${index * angle}deg) translateZ(${tz}px)`;
    
    cardEl.innerHTML = `
      <img src="${pkmn.img}" alt="${pkmn.engName}" draggable="false">
      <h3>${pkmn.zhName}</h3>
      <div class="eng-name">${pkmn.engName}</div>
      <div class="types">${pkmn.types.map(t => `<span>${t}</span>`).join('')}</div>
      <div class="stats">
        <span class="hp">HP: ${pkmn.hp}</span>
        <span class="atk">ATK: ${pkmn.atk}</span>
      </div>
      <button onclick="selectPlayerCard(${index})">選擇出戰</button>
    `;
    carousel.appendChild(cardEl);
  });
}

// 3D 拖曳滑動支援 (滑鼠 & 觸控)
let currentRotY = 0;
function setupCarouselDrag() {
  let isDragging = false;
  let startX = 0;
  let lastRotY = 0;

  const startDrag = (e) => {
    isDragging = true;
    startX = e.type.includes('mouse') ? e.pageX : e.touches[0].pageX;
    lastRotY = currentRotY;
    carousel.style.transition = 'none'; // 拖曳時取消動畫延遲
  };

  const onDrag = (e) => {
    if (!isDragging) return;
    const currentX = e.type.includes('mouse') ? e.pageX : e.touches[0].pageX;
    const deltaX = currentX - startX;
    currentRotY = lastRotY + (deltaX * 0.5); // 旋轉靈敏度
    carousel.style.transform = `rotateY(${currentRotY}deg)`;
  };

  const endDrag = () => {
    isDragging = false;
    carousel.style.transition = 'transform 0.3s ease-out';
  };

  const scene = document.querySelector('.scene');
  // 滑鼠事件
  scene.addEventListener('mousedown', startDrag);
  window.addEventListener('mousemove', onDrag);
  window.addEventListener('mouseup', endDrag);
  // 觸控事件
  scene.addEventListener('touchstart', startDrag, { passive: true });
  window.addEventListener('touchmove', onDrag, { passive: true });
  window.addEventListener('touchend', endDrag);
}

// ==========================================
// 3. 戰鬥階段邏輯
// ==========================================
async function selectPlayerCard(index) {
  const playerPkmn = playerDeck[index];
  uiStatus.textContent = "尋找對手中...";
  phase1.style.display = 'none';
  
  // 抽一隻隨機對手
  const oppId = Math.floor(Math.random() * 1025) + 1;
  const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${oppId}`);
  const data = await res.json();
  
  const oppHp = data.stats.find(s => s.stat.name === 'hp').base_stat * 3;
  const oppAtk = data.stats.find(s => s.stat.name === 'attack').base_stat;
  
  const oppPkmn = {
    zhName: globalZhDict[data.id] || data.name,
    hp: oppHp, maxHp: oppHp, atk: oppAtk,
    img: data.sprites.other['official-artwork'].front_default || data.sprites.front_default,
    types: data.types.map(t => t.type.name),
    engName: data.name
  };

  startBattle(playerPkmn, oppPkmn);
}

function generateCardHTML(pkmn) {
  return `
    <div class="card">
      <img src="${pkmn.img}" alt="${pkmn.zhName}">
      <h3>${pkmn.zhName}</h3>
      <div class="eng-name">${pkmn.engName}</div>
      <div class="types">${pkmn.types.map(t => `<span>${t}</span>`).join('')}</div>
      <div class="stats">
        <span class="hp" id="hp-${pkmn.isPlayer ? 'player' : 'opp'}">HP: ${pkmn.hp} / ${pkmn.maxHp}</span>
        <span class="atk">ATK: ${pkmn.atk}</span>
      </div>
    </div>
  `;
}

function logMsg(msg, type = 'normal') {
  const p = document.createElement('p');
  p.innerHTML = msg;
  p.className = type;
  battleLog.appendChild(p);
  battleLog.scrollTop = battleLog.scrollHeight; // 自動捲動到底部
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function startBattle(player, opp) {
  phase2.style.display = 'flex'; // 電腦版 flex-row, 手機版 flex-column (CSS處理)
  battleLog.innerHTML = "";
  uiStatus.textContent = "戰鬥開始！";
  
  player.isPlayer = true; opp.isPlayer = false;
  playerSlot.innerHTML = generateCardHTML(player);
  oppSlot.innerHTML = generateCardHTML(opp);

  logMsg(`戰鬥開始！野生 <b>${opp.zhName}</b> 出現了！`, 'sys');
  await sleep(1000);
  logMsg(`去吧！<b>${player.zhName}</b>！`, 'sys');
  await sleep(1000);

  let turn = 1;
  while (player.hp > 0 && opp.hp > 0) {
    logMsg(`--- 第 ${turn} 回合 ---`, 'sys');
    await sleep(800);

    // 玩家攻擊
    let dmg = Math.max(1, Math.floor(player.atk * (0.8 + Math.random() * 0.4))); // 亂數浮動 0.8x ~ 1.2x
    opp.hp = Math.max(0, opp.hp - dmg);
    logMsg(`<b>${player.zhName}</b> 發動攻擊！造成了 <span class="dmg">${dmg}</span> 點傷害！`);
    document.getElementById('hp-opp').textContent = `HP: ${opp.hp} / ${opp.maxHp}`;
    await sleep(800);

    if (opp.hp <= 0) break;

    // 對手攻擊
    dmg = Math.max(1, Math.floor(opp.atk * (0.8 + Math.random() * 0.4)));
    player.hp = Math.max(0, player.hp - dmg);
    logMsg(`<b>${opp.zhName}</b> 發動攻擊！造成了 <span class="dmg">${dmg}</span> 點傷害！`);
    document.getElementById('hp-player').textContent = `HP: ${player.hp} / ${player.maxHp}`;
    await sleep(800);

    turn++;
  }

  // 判定勝負
  await sleep(500);
  if (player.hp > 0) {
    logMsg(`<b>${opp.zhName}</b> 倒下了！你獲得了勝利！`, 'sys');
    uiStatus.textContent = "勝利！點擊按鈕再次挑戰。";
  } else {
    logMsg(`<b>${player.zhName}</b> 倒下了... 戰鬥失敗。`, 'sys');
    uiStatus.textContent = "落敗...點擊按鈕重新招募。";
  }
  
  drawBtn.disabled = false;
}