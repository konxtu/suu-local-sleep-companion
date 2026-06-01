# suu local sleep companion

suu is a local-first sleep companion prototype. The browser app talks to:

- a local OpenAI-compatible LLM server on `http://127.0.0.1:8080/v1`
- a local OpenAI-compatible TTS server on `http://127.0.0.1:8880/v1`

The app itself does not require cloud keys. Large models, generated audio, reference voices, and local runtime checkouts are intentionally ignored by git.

## Requirements

- Node.js 20 or newer
- npm
- Python 3.10 or 3.11
- `llama.cpp` or another OpenAI-compatible local LLM server
- For Irodori-TTS-Lite: a CUDA GPU is recommended. Irodori-TTS-Lite uses the upstream Irodori pipeline plus an int4 runtime patch.

## 1. Install the web app

```sh
npm install
cp .env.example .env.local
```

Edit `.env.local` for your machine. Keep local absolute paths in `.env.local`, not in committed files.

## 2. Start a local LLM

Recommended low-memory Qwen 3.6 example:

```sh
llama-server \
  -hf unsloth/Qwen3.6-35B-A3B-GGUF:UD-IQ1_M \
  --host 127.0.0.1 \
  --port 8080 \
  --ctx-size 32768
```

Then set:

```env
VITE_LOCAL_LLM_BASE_URL=/local-llm/v1
VITE_LOCAL_LLM_MODEL=Qwen3.6-35B-A3B-UD-IQ1_M.gguf
VITE_LOCAL_LLM_API_MODE=auto
VITE_LOCAL_LLM_TIMEOUT_MS=90000
```

`Qwen3.6-35B-A3B` is a MoE model with about 3B active parameters per token, but the `UD-IQ1_M` GGUF is still a large file. If your hardware is tighter, use any OpenAI-compatible local model and set `VITE_LOCAL_LLM_MODEL` to the model name exposed by `/v1/models`.

## 3. Install Irodori TTS

Keep the upstream TTS repo outside git-tracked files:

```sh
git clone https://github.com/Aratako/Irodori-TTS.git third_party/Irodori-TTS
cd third_party/Irodori-TTS
python -m venv .venv
. .venv/bin/activate
pip install -U pip
pip install -e .
pip install git+https://github.com/kizuna-intelligence/Irodori-TTS-Lite.git
pip install pyopenjtalk fastapi uvicorn huggingface_hub
cd ../..
```

Windows PowerShell activation:

```powershell
third_party\Irodori-TTS\.venv\Scripts\Activate.ps1
```

If Lite is not suitable for your environment, use the upstream checkpoint path in the fallback section below.

## 4. Configure TTS

Default Lite/int4 settings:

```env
VITE_LOCAL_TTS_BASE_URL=/local-tts/v1
VITE_LOCAL_TTS_MODEL=irodori-lite-int4
VITE_LOCAL_TTS_VOICE=suu_custom_saved
VITE_LOCAL_TTS_TIMEOUT_MS=60000
VITE_TTS_BROWSER_FALLBACK=0

IRODORI_TTS_LITE=auto
IRODORI_TTS_CHECKPOINT=kizuna-intelligence/Irodori-TTS-500M-v3-int4
IRODORI_TTS_CHECKPOINT_FILE=model.safetensors
IRODORI_TTS_REQUIRE_REF=0
IRODORI_TTS_STEPS=6
```

Optional CUDA device:

```env
IRODORI_TTS_DEVICE=cuda
```

Optional reference voice:

```env
IRODORI_TTS_REF_WAV=/absolute/path/to/consent-safe-reference.wav
IRODORI_TTS_REQUIRE_REF=1
```

Use only voices you have consent to use. Do not commit reference WAV, latent, or model files.

## 5. Start TTS

macOS/Linux:

```sh
set -a
. .env.local
set +a
. third_party/Irodori-TTS/.venv/bin/activate
npm run tts:irodori
```

Windows PowerShell:

```powershell
Get-Content .env.local | ForEach-Object {
  if ($_ -match '^\s*([^#][^=]+)=(.*)$') {
    [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), 'Process')
  }
}
third_party\Irodori-TTS\.venv\Scripts\Activate.ps1
npm run tts:irodori
```

Health check:

```sh
curl http://127.0.0.1:8880/v1/health
```

## 6. Start the app

In another terminal:

```sh
npm run dev
```

Open the Vite URL, usually `http://127.0.0.1:5174/`.

Inside the app, open the quiet settings panel and edit `Voice feel`. The text can be any natural-language voice description. It is saved in browser storage and sent to the local TTS server as `voice_description` on future synthesis requests.

## Fallback TTS Configs

Caption-only upstream VoiceDesign:

```env
IRODORI_TTS_LITE=0
IRODORI_TTS_CHECKPOINT=Aratako/Irodori-TTS-500M-v2-VoiceDesign
IRODORI_TTS_REQUIRE_REF=0
```

Reference-conditioned upstream base model:

```env
IRODORI_TTS_LITE=0
IRODORI_TTS_CHECKPOINT=Aratako/Irodori-TTS-500M-v2
IRODORI_TTS_REQUIRE_REF=1
IRODORI_TTS_REF_WAV=/absolute/path/to/consent-safe-reference.wav
```

## Troubleshooting

- `POST /local-llm/... ECONNREFUSED`: start `llama-server` on port `8080`, or change the Vite proxy and `VITE_LOCAL_LLM_BASE_URL`.
- `POST /local-tts/... ECONNREFUSED`: start `npm run tts:irodori` and confirm `/v1/health` works on port `8880`.
- TTS health says `loading`: wait for the first model load. Lite and Hugging Face downloads can take time on first run.
- TTS health says `invalid_ref_wav`: fix `IRODORI_TTS_REF_WAV` or set `IRODORI_TTS_REQUIRE_REF=0` for caption-only voice design.
- Browser falls silent after TTS failure: this is intentional unless `VITE_TTS_BROWSER_FALLBACK=1`.

## Git Hygiene

The public repository should include app source, public assets, package files, config, this README, and the local TTS wrapper. It should not include:

- `docs/`
- tests or local QA harnesses
- `node_modules/`, `dist/`, `.cache/`
- `third_party/`
- local model files
- reference voices or generated audio
