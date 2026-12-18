# Genshin Personal Hub (MVP Fase 1)

Web App pessoal de gestão, sincronização, planejamento de farm e consultoria IA para contas de **Genshin Impact**, construído inteiramente na **zona passiva de risco mínimo** perante os Termos de Serviço da HoYoverse (zero automação de inputs, zero leitura de memória, zero captura de cookies privados).

## Visão Geral & Escopo (Fase 1)

1. **Sincronização Pública Não Destrutiva por UID (Enka.Network API):**
   - Validação de UIDs de 9 dígitos (`6`/`7`/`8`/`9`) e 10 dígitos (`18` — Ásia), header `User-Agent` identificável, trava de TTL persistida em `state/profile` (`nextEnkaFetchAt`), tratamento de todos os status HTTP oficiais (`400`, `403`, `404`, `424`, `429` inclusive sem corpo JSON, `500`, `503`, `504`, `profileUnavailable`, vitrine fechada) e merge seletivo preservando itens manuais e do Scanner.
2. **Scanner Inteligente Multimodal (Gemini Vision + HITL Obrigatório):**
   - Pré-processamento client-side via `<canvas>` (evita excesso de ladrilhos `768×768` sem borrar vírgulas decimais nem `%`), suporte a 1–5 prints, áudio curto e notas.
   - Structured Output enxuto no Gemini (`gemini-3.5-flash-lite`) sem enums gigantes, resolução determinística PT-BR/EN → chave GOOD PascalCase via `genshin-db` server-side (incluindo Viajante e Andarilho), verificação de invariantes do jogo e revisão lado a lado **Human-in-the-Loop (HITL)** antes de gravar no Firestore.
3. **Interoperabilidade GOOD v2/v3:**
   - **Exportar GOOD Completo (.json)** compatível com o **Genshin Optimizer**.
   - **Exportar Inventário para SEELIE.me (.json)** (`materials`).
   - **Importar GOOD (.json)** validado com Zod, prévia quantitativa (`dryRun`) e escolha entre **Mesclar (Merge)** ou **Substituir**.
4. **Central da Conta + Planner de Farm Determinístico:**
   - Abas rápidas (`Personagens`, `Armas`, `Artefatos`, `Materiais`) com ícones via `https://gi.yatta.moe/assets/UI/{icon}.png`, edição em 1 clique e flags base do GOOD v3 (`favorite`, `discard`, `elixirCrafted`).
   - Cálculo 100% determinístico em TypeScript via `genshin-db` + widget **"O que farmar hoje"** filtrado pelo dia da semana dos domínios.
5. **Coach IA Contextualizado:**
   - Injeta automaticamente um **Account Snapshot compacto** (`profile`, `roster`, `goals`, sets equipados) no `systemInstruction` do modelo `gemini-4-hydrogen` (com modo rápido/fallback opcional para `gemini-3.5-flash-lite`).

### Fora de Escopo (Reservado para Fase 2)
- Cookies privados da HoYoLAB (`ltuid_v2`/`ltoken_v2`) ou contornos de GeeTest CAPTCHA.
- Integração com a API do Akasha.cv.
- OCR tradicional (Tesseract/OpenCV) ou automação de tela/inputs.
- Craft 3:1 multi-tier, Batch API assíncrona, histórico de snapshots, Roll Value e Google Search Grounding.

---

## Arquitetura de Pastas & Isolamento `server-only`

```text
src/
├── app/
│   ├── api/
│   │   ├── account/route.ts          # GET / PATCH estado compacto da conta
│   │   ├── catalog/                  # Busca e detalhes server-only (genshin-db + Yatta ISR fallback)
│   │   ├── coach/chat/route.ts       # Coach IA com Account Snapshot no systemInstruction
│   │   ├── good/export|import/       # Exportação dupla (GO + SEELIE.me) e importação GOOD
│   │   ├── health/route.ts           # Diagnóstico de ambiente e modelos
│   │   ├── intake/extract|commit/    # Pipeline Gemini Vision + HITL
│   │   ├── planner/calculate/        # Planner determinístico e Domínios do dia
│   │   └── sync/enka[/info]/         # Validação e sync público Enka.Network
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/                       # Client Components (zero imports de genshin-db/firebase-admin)
└── lib/
    ├── client/                       # Auth Firebase client, apiFetch, canvas downscaler
    ├── schemas/                      # Contratos canônicos Zod (good-firestore.ts, enka.ts, api.ts)
    ├── server/                       # Todos marcados com `import "server-only"`
    └── shared/                       # Helpers puros isomórficos (toGoodKey, rótulos PT-BR, buckets)
```

> **Isolamento de Bundle:** `genshin-db`, `firebase-admin` e `@google/genai` são importados **exclusivamente** em módulos `src/lib/server/*` marcados com `import "server-only"` e configurados em `serverExternalPackages` no [next.config.ts](next.config.ts), impedindo que os 80+ MB do catálogo cheguem ao bundle do navegador.

---

## Modelagem Compacta no Firestore `(default)`

Para permanecer confortavelmente no tier gratuito do Firestore (1 GiB, 50k leituras/dia, 20k escritas/dia), todo o estado de cada usuário reside em poucos documentos sob `users/{userId}/state/`:

| Documento | Conteúdo |
| :--- | :--- |
| `users/{userId}/state/profile` | UID, nickname, signature, AR, Nível de Mundo, servidor, `lastEnkaSync`, `nextEnkaFetchAt`, notas |
| `users/{userId}/state/roster` | Mapas `characters` e `weapons` (GOOD com `id` único para cópias repetidas) |
| `users/{userId}/state/materials` | Mapa plano `items: Record<string, number>` pronto para exportação 1:1 no SEELIE.me |
| `users/{userId}/state/artifacts_0` | Particionável em `artifacts_1`, `artifacts_2` caso se aproxime de 1 MiB |
| `users/{userId}/state/goals` | Lista de metas de ascensão de personagens, armas e talentos |

As regras de acesso e validação estrutural estão definidas em [firestore.rules](firestore.rules).

---

## Setup Local

### 1. Pré-requisitos
- Node.js 22+ e npm
- Conta Google / Projeto no Firebase com:
  - **Firestore Database** criado no banco `(default)` (modo Nativo)
  - **Authentication → Google Sign-In** ativado (caso não utilize `SINGLE_USER_MODE=true`)
- Chave da **Google Gemini API** (`GEMINI_API_KEY`)

### 2. Instalação e Variáveis de Ambiente

```bash
npm install
cp .env.example .env.local
```

Edite `.env.local` conforme o modo desejado:
- **Modo Single-User local (mais rápido para uso individual):**
  - `SINGLE_USER_MODE=true`
  - `NEXT_PUBLIC_SINGLE_USER_MODE=true`
  - `SINGLE_USER_ID=local-owner`
  - Preencha `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (ou `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`) e `GEMINI_API_KEY`.
- **Modo Multi-usuário / Google Sign-In:**
  - Mantenha `SINGLE_USER_MODE=false` e preencha também todas as variáveis `NEXT_PUBLIC_FIREBASE_*` do seu Web App no Console do Firebase.
- **Roteamento de modelos Gemini:**
  - `GEMINI_EXTRACTION_MODEL=gemini-3.5-flash-lite`
  - `GEMINI_COACH_MODEL=gemini-4-hydrogen`
  - Modelos legados/proibidos (`gemini-2.5-flash` e `gemini-3.1-flash-lite`) são bloqueados explicitamente em runtime.

### 3. Executar em Desenvolvimento

```bash
npm run dev
```

Acesse `http://localhost:3000`.

### 4. Regras de Segurança do Firestore
Publique [firestore.rules](firestore.rules) no seu projeto Firebase:

```bash
firebase deploy --only firestore:rules
```

---

## Scripts de Verificação

```bash
npm test       # Executa suíte Vitest (schemas, name-resolver, enka-mapper, HITL, planner, env)
npm run typecheck
npm run lint
npm run build
```
