# Локальный режим разбора правил OLYMP

После явного согласия браузер использует Transformers.js 3.8.1, одно вычислительное ядро ONNX Runtime Web и WebAssembly SIMD. Этот вариант работает на компьютерах без WebGPU и без заголовков межсайтовой изоляции. Проект также рассмотрел WebLLM 0.2.89. Для генерации ему нужен совместимый адаптер WebGPU; обычный Chromium испытательной среды адаптер не предоставил. Сравнения скорости двух движков на поддерживаемом GPU не проводилось.

## Происхождение

Три исполняемых файла здесь являются неизменёнными файлами dist из npm-пакета `@huggingface/transformers@3.8.1`. Код исходного релиза имеет commit `2ec882e739e4cb461f8d440d4d7394cbf5372429`. Пакет включает ONNX Runtime Web `1.22.0-dev.20250409-89f8206ba4`; следует брать скомплектованные с ним WASM и загрузчик. [Исходники Transformers.js](https://github.com/huggingface/transformers.js/tree/2ec882e739e4cb461f8d440d4d7394cbf5372429) · [Пакет npm](https://www.npmjs.com/package/@huggingface/transformers/v/3.8.1) · [WebLLM](https://github.com/mlc-ai/web-llm)

Веса Qwen2.5-0.5B-Instruct и upstream Transformers.js распространяются по Apache-2.0. Сайт загружает модель из публичной ONNX-конверсии `onnx-community/Qwen2.5-0.5B-Instruct`, ревизия `22942cb7d7ba4cc81bb4673549ca4d4614469b5e`. Принимается только `onnx/model_int8.onnx` с SHA-256 `41834041ab1b29eff9fc592f1a29a1844133aea35832ea9fa91682be13016100`. Ещё четыре файла токенизатора и конфигурации также проходят сверку размера и SHA-256 перед записью в кеш. Полный манифест находится в `local-model-files.mjs`. [Исходная модель и лицензия](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/tree/7ae557604adf67be50417f59c2c2f167def9a775) · [Выбранная конверсия](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/tree/22942cb7d7ba4cc81bb4673549ca4d4614469b5e)

Набор для первого запуска занимает до 541 665 675 байт. Из них 519 136 999 байт приходятся на веса, токенизатор и настройки. Временная память процесса при проверке и генерации дополнительно включает декодер, тензоры, копии весов и кеш внимания. Локальная генерация требует значительно больше памяти, чем размер файла. На устройствах с небольшим запасом памяти доступен лёгкий режим.

## Сверка и воспроизведение

Для проверки сохранённых файлов из этой папки выполните `sha256sum -c SHA256SUMS`. Восстановить ровно те же три исполняемых файла можно следующим образом в чистой временной папке с Node.js и npm.

```sh
npm pack @huggingface/transformers@3.8.1 --ignore-scripts
tar -xf huggingface-transformers-3.8.1.tgz
```

Скопируйте из `package/dist/` только имена из `SHA256SUMS`, повторите сверку и лицензионные уведомления сохраните рядом. SHA-512 npm-архива в формате SRI — `sha512-tsTk4zVjImqdqjS8/AOZg2yNLd1z9S5v+7oUPpXaasDRwEDhB+xnglK1k5cad26lL5/ZIaeREgWWy0bs9y9pPA==`. Независимая смена версии модели требует проверки браузерного токенизатора, разрешённых токенов выбора, точности выдержек и пределов памяти.

## Лицензии

Тексты лицензий и уведомлений доступны в [licenses](licenses/). Transformers.js использует Apache-2.0; ONNX Runtime, ONNX Runtime Common, Jinja и Platform.js поставляются по MIT. Для нативного вычислительного ядра приложены сведения Microsoft из выпуска 1.22.0. FlatBuffers и Long используют Apache-2.0, protobufjs и его вспомогательные модули перечисляют BSD-3-Clause. В guid-typescript 1.0.9 автор указывает ISC в опубликованном пакете. Ведомость зависимостей распространяемой сборки доступна в [upstream lockfile](https://github.com/huggingface/transformers.js/blob/2ec882e739e4cb461f8d440d4d7394cbf5372429/package-lock.json).
