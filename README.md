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

## Arquitetura de Pastas & Persistência 100% Client SDK + `/api/*` Stateless

```text
├── firebase-applet-config.json       # Config Web/Firestore provisionada (AI Studio / Firebase)
├── firebase-blueprint.json           # Blueprint canônico das 5 entidades Firestore
├── firestore.rules                   # Regra recursiva ancorada em request.auth.uid (/users/{userId}/{document=**})
├── metadata.json                     # Metadados do applet (permissão de microfone + Gemini server-side)
├── next.config.ts                    # allowedDevOrigins para preview + serverExternalPackages
└── src/
    ├── app/api/                      # Route Handlers 100% stateless (Enka, Intake, Coach, GOOD, Hydrate, Catalog, Planner)
    ├── components/                   # Client Components mobile-first (grade 2×2 no celular)
    └── lib/
        ├── client/                   # Google Sign-In popup, account-store (Firebase Client SDK), canvas, api-client
        ├── schemas/                  # Contratos canônicos Zod (good-firestore.ts, enka.ts, api.ts)
        ├── server/                   # Todos marcados com `import "server-only"` (zero acesso ao Firestore no servidor)
        └── shared/                   # Helpers isomórficos (account-state.ts, firebase-config.ts, toGoodKey, buckets)
```

> **Isolamento de Bundle:** `genshin-db` e `@google/genai` são importados **exclusivamente** em módulos `src/lib/server/*` marcados com `import "server-only"` e configurados em `serverExternalPackages` no [next.config.ts](next.config.ts), impedindo que os 80+ MB do catálogo cheguem ao bundle do navegador.

---

## Persistência Autenticada no Firestore & Modelagem Compacta

Para eliminar erros de `Missing or insufficient permissions` e dispensar qualquer chave privada (`FIREBASE_PRIVATE_KEY`) no servidor:
- **Toda leitura e escrita no Firestore ocorre diretamente no navegador pelo Firebase Client SDK autenticado** ([account-store.ts](src/lib/client/account-store.ts)), sempre usando `auth.currentUser.uid` nos caminhos e somente após `onAuthStateChanged` confirmar `user !== null`.
- **Todas as rotas `/api/*` são 100% stateless**: recebem o estado necessário no corpo JSON, processam Enka.Network / Gemini / `genshin-db` estritamente no servidor e devolvem o resultado pronto para o cliente autenticado persistir no Firestore.
- **[firestore.rules](firestore.rules)** utiliza a regra recursiva `match /users/{userId}/{document=**}` exigindo `request.auth != null && request.auth.uid == userId` (cobrindo os 5 documentos compactos sob `users/{uid}/state/*`).
- **[firebase-config.ts](src/lib/shared/firebase-config.ts)** lê `NEXT_PUBLIC_FIREBASE_*` (se preenchidas) ou [firebase-applet-config.json](firebase-applet-config.json) (incluindo `firestoreDatabaseId`).

Todo o estado de cada usuário reside em poucos documentos compactos sob `users/{auth.uid}/state/`:

| Documento | Conteúdo |
| :--- | :--- |
| `users/{auth.uid}/state/profile` | UID, nickname, signature, AR, Nível de Mundo, servidor, `lastEnkaSync`, `nextEnkaFetchAt`, notas |
| `users/{auth.uid}/state/roster` | Mapas `characters` e `weapons` (GOOD com `id` único para cópias repetidas) |
| `users/{auth.uid}/state/materials` | Mapa plano `items: Record<string, number>` pronto para exportação 1:1 no SEELIE.me |
| `users/{auth.uid}/state/artifacts_0` | Particionável em `artifacts_1`, `artifacts_2` caso se aproxime de 1 MiB |
| `users/{auth.uid}/state/goals` | Lista de metas de ascensão de personagens, armas e talentos |

---

## Setup Local

```bash
npm install
cp .env.example .env.local
```

1. **Firebase (Google Sign-In + Client SDK):**
   - Preencha `firebase-applet-config.json` (ou `NEXT_PUBLIC_FIREBASE_*` no `.env.local`), aplique [firestore.rules](firestore.rules) no projeto Firebase e defina `GEMINI_API_KEY`.
2. **Preview no AI Studio / Next.js 16:**
   - `next.config.ts` libera `**.run.app`, `aistudio.google.com`, `**.aistudio.google.com`, `**.googleusercontent.com`, `localhost`, `127.0.0.1` e o host dinâmico de `APP_URL` em `allowedDevOrigins` para carregar `/_next/static/*` sem erro 403 no iframe de preview.

```bash
npm run dev
```

---

## Scripts de Verificação

```bash
npm test       # Suíte Vitest (schemas, account-store, rotas stateless, name-resolver, enka-mapper, HITL, planner, env)
npm run typecheck
npm run lint
npm run build
```
