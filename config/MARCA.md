# Identidad de Agenda Virtual

## Cambiar el tema de los dos clientes

1. Edita `brand.accent` en `config/design-tokens.json` con un color de seis dígitos, por ejemplo `#2167d5`. Ajusta `brand.wash` entre 0 y 12 para cambiar el tinte del fondo. Las bases de cada modo están en `color.claro` y `color.oscuro`.
2. Ejecuta `node scripts/generate-design-tokens.mjs` desde la raíz y conserva los archivos generados junto con los cambios de origen.
3. Comprueba la sincronización con `node scripts/generate-design-tokens.mjs --check`. Ejecuta `pnpm exec vitest run tests/agenda-appearance.test.ts` para revisar el contraste y los recursos. Vuelve a compilar los clientes para distribuir el cambio.

`config/brand-palette.ts` calcula los estados de botones, superficies y texto. Las pantallas web consumen las variables `--ds-color-*` y las nativas usan `useNativeTheme()`. Las opciones de Apariencia de la web se aplican durante la sesión. El móvil conserva la elección de modo por instalación.

## Cambiar imágenes

Reemplaza los originales WebP en `apps/web/public/` y ejecuta el mismo generador. Los archivos en `apps/mobile/assets/` son copias generadas. Los componentes acceden a `images` desde el módulo `brand-assets` de su cliente. Las URL web cambian cuando cambian los bytes del archivo.

| Original | Uso |
| --- | --- |
| `agenda-mark.webp` | Símbolo transparente de 512 × 512 en los dos clientes, favicon e icono web |
| `agenda-virtual.webp` | Máscara horizontal de proporción 3 a 1. La web toma el texto desde el 30 % del ancho y aplica el acento desde el 65 % |
| `agenda-maskable.webp` | Variante de 512 × 512 con margen para recorte del sistema |
| `ari.webp` | Retrato de Ari en agenda, chat y acceso. La animación del acceso usa coordenadas de 1254 × 1254 y requiere revisión si se cambia la silueta |
| `ari-offline.webp` | Ilustración transparente de la pantalla sin conexión (3 a 2) |
| `ari-landscapes/{dawn,morning,afternoon,night}.webp` | Fondos según la hora local |

Los iconos de controles, los gestos animados y los paisajes que reaccionan al tema se dibujan en código. Para una nueva imagen estática, registra su WebP en el catálogo del generador.

## Desplegables web

`apps/web/src/components/ui/` reúne el componente compartido `dropdown.tsx` y sus estilos en `dropdown.css`. AgendaApp lo monta una vez para todos los selectores simples, incluidos los de los diálogos. Para añadir un campo, usa un `select` con su etiqueta, sus opciones y el manejador normal del formulario. Cada `option` admite `disabled` y un `data-hint` opcional. Conserva las variables del tema para que los cambios de marca lleguen a todas las vistas.

La web ya usa TypeScript y Vite. El desplegable usa Motion y CSS del proyecto. Si se incorporan componentes que requieran Tailwind y shadcn, desde `apps/web` ejecuta `pnpm add -D tailwindcss @tailwindcss/vite`, registra el complemento de Vite, importa Tailwind en el CSS de entrada y configura el alias `@/` hacia `src/` tanto en Vite como en TypeScript. Después ejecuta `pnpm dlx shadcn@latest init` y apunta `ui` a `@/components/ui` para compartir la misma carpeta.
