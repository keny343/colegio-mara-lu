# Tokens de design (Fase 2 da reestruturação UX/UI)

Todos os componentes usam tokens semânticos definidos em `frontend/src/index.css` (`:root`).
As cores primitivas (`--laranja`, `--castanho`, `--bege`…) só são usadas dentro de `:root`.

## Cor
| Token | Uso |
| --- | --- |
| `--color-paper` / `--color-surface` / `--color-surface-muted` / `--color-surface-sunken` | Fundo, cartões, zonas suaves, cabeçalhos de tabela |
| `--color-border` / `-subtle` / `-strong` | Bordas |
| `--color-ink`, `--color-ink-muted`, `--color-ink-subtle` | Texto castanho (12,2 / 7,6 / 4,5:1) |
| `--color-text`, `--color-text-muted`, `--color-text-subtle` | Texto neutro quente (≥ 4,5:1) |
| `--color-on-dark`, `--color-brand-on-dark` | Texto sobre castanho (sidebar, hero, navbar) |
| `--color-brand` | Laranja decorativo: ícones, barras, bordas, foco. Nunca texto pequeno. |
| `--color-brand-strong` (+ `-hover`) | Texto laranja, links e botão primário (≥ 4,6:1 em todas as superfícies) |
| `--color-{success,warning,danger,info}` | Pontos e barras |
| `--color-{…}-fg` / `-bg` / `-border` | Texto, fundo e borda de estado (AA) |

## Tipografia
Escala única: `--text-xs` 12 · `--text-sm` 14 · `--text-md` 16 · `--text-lg` 18 · `--text-xl` 22 · `--text-2xl` 28 · `--text-3xl` 36 px.
Os `clamp()` só existem nos títulos das páginas públicas.

## Raios, sombras, foco
- Raios: `--radius-control` 6, `--radius-card` 10, `--radius-modal` 16, `--radius-pill`.
- Sombras: `--sombra-sm`, `--sombra-lg` (+ `--sombra-brand` para o botão de destaque).
- Foco: `--focus-ring`, `--focus-ring-danger`, `--focus-ring-success`.

## Excepções documentadas
- `src/theme/chartColors.js`: o Recharts precisa de cores literais; valores iguais aos tokens.
- `src/utils/relatorioNotas.js`: HTML de impressão independente da aplicação.
