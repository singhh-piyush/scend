// What Scend downloads for Phonon, pinned to a commit on Hugging Face. Model
// and voices are Apache 2.0.
const model =
  "https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f/";
const voice =
  "https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices/";
const files = {
  weights: {
    file: "model.q8.gguf",
    size: 64512352,
    sha256: "a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae",
    url: model + "model.q8.gguf",
  },
  tokenizer: {
    file: "tokenizer.json",
    size: 277967,
    sha256: "691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936",
    url: model + "tokenizer.json",
  },
  config: {
    file: "config.json",
    size: 4634,
    sha256: "b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85",
    url: model + "config.json",
  },
};
// The first one is the default.
const voices = {
  everly: {
    name: "Everly",
    kind: "Female",
    file: "voices/everly.safetensors",
    size: 256136,
    sha256: "958ea94da14f46dd48c7f64adac11ed2ad2aa45f7ccd165dfebab5272664402e",
    url: voice + "vjFyp2BcCyTlUmYb.safetensors",
  },
  preston: {
    name: "Preston",
    kind: "Male",
    file: "voices/preston.safetensors",
    size: 256136,
    sha256: "6e04b84d3ae8751b22bca0a4f63936f9cb648f4f2182b2d0788071ea1c0b68a1",
    url: voice + "qIxlZ7Ei8KvWlyQH.safetensors",
  },
};
module.exports = { files, voices };
