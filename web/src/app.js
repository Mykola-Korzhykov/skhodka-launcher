import { fetchLatestLauncher } from "./latest.js";

const downloadButton = document.querySelector("#download-button");
const buttonLabel = downloadButton.querySelector(".button-label");
const releaseStatus = document.querySelector("#release-status");
const retryButton = document.querySelector("#retry-button");

function setLoading() {
  downloadButton.removeAttribute("href");
  downloadButton.setAttribute("aria-disabled", "true");
  downloadButton.classList.add("is-loading");
  buttonLabel.textContent = "ПОЛУЧАЕМ ВЕРСИЮ";
  releaseStatus.textContent = "Проверяем актуальную Stable версию…";
  releaseStatus.classList.remove("is-error");
  retryButton.hidden = true;
}

function setReady(metadata) {
  downloadButton.href = metadata.url;
  downloadButton.setAttribute("aria-disabled", "false");
  downloadButton.classList.remove("is-loading");
  buttonLabel.textContent = "СКАЧАТЬ ЛАУНЧЕР";
  releaseStatus.textContent = `Версия: ${metadata.version}`;
  releaseStatus.classList.remove("is-error");
}

function setUnavailable() {
  downloadButton.removeAttribute("href");
  downloadButton.setAttribute("aria-disabled", "true");
  downloadButton.classList.remove("is-loading");
  buttonLabel.textContent = "СКАЧАТЬ ЛАУНЧЕР";
  releaseStatus.textContent = "Не удалось получить актуальную версию.";
  releaseStatus.classList.add("is-error");
  retryButton.hidden = false;
}

async function loadLatest() {
  setLoading();
  try {
    setReady(await fetchLatestLauncher());
  } catch {
    setUnavailable();
  }
}

retryButton.addEventListener("click", loadLatest);
loadLatest();
