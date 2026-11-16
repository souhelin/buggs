# BUGGS para Android — GGUF local

Aplicativo Android independente que empacota o código do pacote **BuggsAI-GGUF** em `app/src/main/assets`. Não depende de uma URL de hospedagem nem do runtime Perchance durante a execução.

## Gerar APK pelo GitHub

1. Abra **Actions** neste repositório.
2. Execute **Build BUGGS Android APK** (ou aguarde o build automático após alterações em `app/`).
3. Quando terminar, abra a execução e baixe o artefato **BUGGS-Android-debug**.
4. Extraia o ZIP e instale `app-debug.apk` no Android.

O APK é de depuração. Não é uma versão release assinada.

## Configurar o modelo GGUF

O app usa a API compatível com OpenAI do `llama.cpp`.

- Servidor no mesmo aparelho: `http://127.0.0.1:8080/v1`.
- Servidor em outro computador na mesma rede: informe o IP local desse computador, por exemplo `http://192.168.0.20:8080/v1`.
- O servidor precisa aceitar CORS da origem `https://appassets.androidplatform.net`.
- Não exponha o servidor à internet nem deixe uma API sem autenticação acessível por redes públicas.

O APK não inclui os pesos GGUF. O arquivo do modelo precisa ser carregado pelo servidor llama.cpp.

## Portabilidade e recursos

- A interface e os módulos `genui.js`, `models.js`, `code-ide.js` e `multiagent.js` foram copiados do pacote GGUF enviado.
- As 25 funções JavaScript de `main.pjs` relacionadas a pesquisa, filtros, operadores, calendário e Bluesky foram convertidas para `src/perchance-standalone.js` e expostas ao front-end.
- A pesquisa DuckDuckGo usa uma ponte Android limitada aos domínios oficiais do DuckDuckGo, contornando a restrição CORS do WebView sem abrir acesso HTTP arbitrário pela ponte.
- Conversas e preferências são mantidas no armazenamento local do WebView.

## Limitações conhecidas

- A geração de imagens do Perchance dependia de um plugin remoto e não foi portada. A interface informa que esse recurso não está disponível nesta versão Android.
- A busca e os resultados DuckDuckGo são obtidos pela ponte nativa. A leitura de páginas externas na pesquisa profunda depende de CORS do site consultado e pode não funcionar em alguns domínios.
- O servidor GGUF precisa estar acessível pela rede do aparelho. Em celular, `127.0.0.1` significa o próprio celular, não o computador.

## Compilar localmente

Requisitos: JDK 17 e Gradle 8.9.

```bash
gradle --no-daemon :app:assembleDebug
```

APK: `app/build/outputs/apk/debug/app-debug.apk`.
