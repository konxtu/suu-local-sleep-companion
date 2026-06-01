# suu local reference voices

The default Lite setup can use a saved natural-language voice description without a reference WAV. If you want reference-conditioned generation, put one consent-safe reference voice here:

```text
local/reference-voices/suu_reference.wav
```

Recommended recording:

- 10-18 seconds
- Japanese, calm, low-stimulation delivery
- no music, reverb, background noise, or sudden emotion
- recorded by someone who explicitly permits this prototype use
- not a celebrity, voice actor, public figure, or any person without consent

WAV/PT files in this folder are gitignored. The server also accepts absolute paths:

```sh
export IRODORI_TTS_REF_WAV=/absolute/path/to/reference.wav
export IRODORI_TTS_REF_LATENT=/absolute/path/to/reference.pt
```
