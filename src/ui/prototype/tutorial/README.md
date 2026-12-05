# PROTOTYPE: Tutorial Guidance UI (#228)

> Three structurally different tutorial guidance variants (`A`, `B`, `C`), switchable via `?variant=A|B|C&step=...`, on the existing game page (dev builds only; inert without `?variant=`).

## Run

```bash
npm run dev
```

Open:
- Variant A (`근접 말풍선 + SVG 스포트라이트`): `http://localhost:5173/?variant=A&step=prep-map`
- Variant B (`상단 고정 교관 띠 + 비차단 테두리`): `http://localhost:5173/?variant=B&step=prep-map`
- Variant C (`입력 칸 도킹 카드 + SVG 지시선`): `http://localhost:5173/?variant=C&step=prep-map`

Use `[` / `]` or the floating bottom bar to switch variants and steps (`prep-map`, `prep-start`, `obs-view`, `input-composer`, `incomplete`, `debrief`, `entry`).
