const select = document.querySelector("#set-select");
const startButton = document.querySelector("#start");
const stopButton = document.querySelector("#stop");
const statusNode = document.querySelector("#status");
const answerSets = globalThis.QUIZ_ANSWER_SETS || {};

for (const name of Object.keys(answerSets)) {
  const option = document.createElement("option");
  option.value = name;
  option.textContent = name;
  select.append(option);
}

function showStatus(text) {
  statusNode.textContent = text;
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "QUIZ_AUTOMATION_STATUS") return;
  showStatus(message.text);
  if (message.done) {
    startButton.disabled = false;
    stopButton.disabled = true;
  }
});

startButton.addEventListener("click", async () => {
  const setName = select.value;
  const questions = answerSets[setName];
  if (!questions?.length) return showStatus("Bộ đáp án đang trống.");

  startButton.disabled = true;
  stopButton.disabled = false;
  showStatus("Đang kết nối với tab hiện tại…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("Không tìm thấy tab hiện tại.");
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
    chrome.tabs.sendMessage(tab.id, { type: "QUIZ_AUTOMATION_START", setName, questions });
    showStatus("Đã bắt đầu. Bạn có thể bấm Dừng bất cứ lúc nào.");
  } catch (error) {
    startButton.disabled = false;
    stopButton.disabled = true;
    showStatus(`Không thể chạy trên trang này: ${error.message}`);
  }
});

stopButton.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: "QUIZ_AUTOMATION_STOP" });
  showStatus("Đã gửi yêu cầu dừng.");
});
