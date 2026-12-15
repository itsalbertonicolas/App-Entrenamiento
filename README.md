# Entrena · app de entrenamiento

App web instalable (PWA) para entrenador y clientes. Funciona en iPhone, Android y ordenador
sin pasar por las tiendas de apps y sin coste.

- **Cliente:** inicio con resumen semanal, agenda, entrenos con registro de kg / reps / RIR / notas,
  temporizador de descanso y tabata, evolución (peso, medidas, pasos, fotos), mensajes con
  texto, audio, fotos y vídeos, y perfil con notificaciones configurables.
- **Entrenador (en la misma app):** panel de cumplimiento por clientes, invitaciones por enlace,
  fichas de cliente (formulario inicial, agenda, entrenos, evolución, archivos, mensajes, pagos),
  correcciones con aviso al cliente, programas en calendario, entrenamientos, biblioteca de
  ejercicios (empieza vacía), recursos (PDF y vídeos) y estadísticas de negocio.
  El entrenador también puede asignarse programas a sí mismo y entrenar desde "Mi entreno".

Tecnología: React + Vite (PWA) y Supabase (base de datos, cuentas, archivos y tiempo real).

## Puesta en marcha

1. **Supabase** (gratis): crea un proyecto en https://supabase.com.
   - En *SQL Editor*, pega y ejecuta `supabase/migrations/0001_init.sql`.
   - En *Authentication → URL Configuration*, pon como *Site URL* la dirección de la app
     (por ejemplo `https://tu-app.vercel.app`) y añádela también en *Redirect URLs*.
   - En *Project Settings → API* copia la *Project URL* y la *anon public key*.
2. **Variables:** copia `.env.example` a `.env` y pega esos dos valores.
3. **Publicar** (gratis): importa el repositorio en https://vercel.com, añade las dos variables
   `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` y despliega.
4. **Tu cuenta de entrenador:** entra en la app, crea tu cuenta y ejecuta
   `supabase/hacerme_entrenador.sql` (con tu correo) en el SQL Editor. Vuelve a entrar.
5. **Instalar en el móvil:** abre la web y usa "Añadir a pantalla de inicio" (Safari) o
   "Instalar app" (Chrome).

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
```

## Pendiente para siguientes fases

- Notificaciones push con la app cerrada (ahora llegan con la app abierta o en segundo plano reciente).
- Cobro de suscripciones (Stripe) cuando haya alta de autónomo. Ahora los pagos se registran a mano.
- Conexión con Apple Salud / Google Fit para los pasos (ahora se apuntan a mano).
- Varios entrenadores (la base de datos ya lo permite).

## Alojamiento en Cloudflare (gratis, uso comercial permitido)

- **Web**: Cloudflare Pages, conectado a este repositorio de GitHub. Comando de build `npm run build`, carpeta `dist`.
- **Archivos** (fotos, audios, vídeos): Cloudflare R2, bucket `media`. Las funciones de `functions/api` suben, firman y borran archivos
  con las mismas reglas de acceso que la base de datos (cada cliente lo suyo; el entrenador, lo de sus clientes).
- `wrangler.toml` ya declara el bucket y la URL de Supabase. En Cloudflare solo hay que añadir la variable secreta `MEDIA_SECRET`
  (cualquier texto largo y aleatorio) en Settings → Variables and Secrets.
- Supabase se usa solo para cuentas y datos. En Supabase → Authentication → URL Configuration, la Site URL debe ser la dirección de Pages.

## Experto (buscar en el libro del curso)

Sección **Experto** del panel del entrenador: un chat para consultar el *Manual Experto en Culturismo Natural*. No usa IA ni
servicios de pago: todo lo que muestra es texto literal del libro.

- **Páginas literales:** "¿qué pone en la página 300?" (o "páginas 300 a 302") muestra el texto de esas páginas tal cual.
- **Búsqueda por tema:** la función `buscar_libro` de Postgres (búsqueda de texto completo en español) devuelve las páginas más
  relevantes con fragmentos literales y las palabras buscadas resaltadas. Un toque abre la página entera.
- **El libro** se guarda página a página en la tabla `libro_paginas`, privada para cada entrenador. Se carga una vez desde la propia
  pantalla Experto, que lo lee del visor online del libro. Lo que en el libro son imágenes (algunas tablas y gráficos) no tiene texto.

- **Favoritos:** cualquier búsqueda se puede guardar, en carpetas (tabla `libro_favoritos`).
- **Desarrollar (IA gratis, en cada página):** `functions/api/explicar.ts` pasa el texto de las páginas encontradas a la IA gratuita de Cloudflare
  (Workers AI, binding `AI` en `wrangler.toml`) con la orden de usar solo ese texto y citar las páginas. El plan gratis tiene un
  cupo diario; al agotarlo deja de responder hasta el día siguiente, sin cobrar.

- **Preguntas con IA:** `functions/api/preguntar.ts` lee la pregunta entera, elige las páginas con el índice del libro y una
  búsqueda amplia, y responde solo con su texto. Si se acaba el cupo diario, la app vuelve a la búsqueda por palabras.
- **Página original:** `libro_paginas.imagen` guarda el nombre de la imagen de cada página en el visor del libro; la app la enlaza.

Puesta en marcha:
1. Ejecuta `supabase/migrations/0009_experto.sql`, `0010_experto_favoritos.sql` y `0011_experto_imagenes.sql` en el SQL Editor de Supabase.
2. Entra en Experto y pulsa "Cargar libro".
