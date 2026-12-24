# Pets & Lab — LIMS + sitio web

Sistema de laboratorio veterinario para Pets & Lab (área de diagnóstico de la clínica
Pets & Pets, Cali). Next.js 14 (App Router) + Prisma + PostgreSQL (Supabase) + NextAuth +
Tailwind. Desplegado en Vercel, dominio `petslab.com.co`.

## Estructura de rutas

- `app/(web)/` — sitio público de marketing (Inicio, Servicios, Veterinarios, Nosotros,
  Contacto) + **Portal Vet** (`app/(web)/portal-vet/`, botón "Portal Vet" del `Nav`) para
  clínicas: registro público (crea `Clinic` + usuario `CLINIC` que entra con su correo). Las clínicas
  creadas por el personal en `/clientes` también entran con su correo (obligatorio al crearlas) y la clave
  inicial `lib/portalAccount.ts: DEFAULT_PORTAL_PASSWORD` (123456789); la ficha de la clínica muestra el
  usuario y permite restablecer la clave. Las cuentas antiguas sin correo (`@portal.petslab`) entran con el
  nombre de la clínica,
  lista de exámenes por paciente y "Nueva solicitud". `/resultados` solo redirige ahí.
- Sedes (`ClinicBranch`): una clínica = una cuenta/NIT con una o varias sedes (dirección). El registro
  del Portal Vet crea la sede principal con la dirección (+ sedes extra opcionales); la clínica
  las administra en `/portal-vet/sedes` y el staff en `/clientes/[id]` (`components/BranchManager.tsx`,
  `actions/branches.ts`). Cada `Order` tiene `branchId`: si la clínica tiene sedes es obligatoria y
  debe ser suya (`lib/orders.ts: resolveBranch`). La sede sale en Muestras, Panel, Caja, el Portal
  (con filtro por sede) y el PDF. Un NIT ya registrado no puede crear otra cuenta: agrega una sede.
- Mapa de clientes (`app/(lab)/clientes/mapa/`, permiso `clientes.ver`; botón "Mapa" en Clientes): un punto por sede
  (`ClinicBranch.lat/lng`), tamaño = muestras enviadas, color = activo en 90 días / sin muestras / Pets & Pets. Leaflet +
  OpenStreetMap. `lib/geocode.ts` ubica la dirección por el cruce de calles de la nomenclatura ("Calle 10 # 31-143" =
  Calle 10 con Carrera 31) en Overpass, y si no, Nominatim solo si cae en la ciudad (mejor sin ubicar que mal ubicada).
  Se ubica al crear/cambiar la dirección de una sede (`actions/branches.ts`) y con "Ubicar las que faltan"; arrastrar un
  punto la guarda a mano (`geoManual = true`, `actions/geo.ts`, `clientes.editar`) y ya no se recalcula sola.
- Plan de mensajeros (`app/(lab)/clientes/mensajeros/`, permiso `mensajeros`: ADMIN, STAFF, COMERCIAL y DOMICILIARIO —
  no CONTADOR; en el menú lateral y con botón en el Mapa de clientes):
  rutas fijas que salen y vuelven al laboratorio (sede Pets & Pets de Colseguros) para las sedes con N+ muestras en 30 días
  (órdenes sin SOLICITADA), 1–4 mensajeros, base sugerida y clínicas "por pedido". Cálculo en el navegador con
  `lib/messengerRoutes.ts` (barrido por ángulo + 2-opt; supuestos en `SUPUESTOS`). Solo lectura: no guarda nada.
  Horario (`agenda`, constantes `JORNADA`): todas las vueltas que caben entre 8:00 y 17:00 (máx. 4), cada una = ruta + 15 min
  de entrega en el laboratorio, 20 min de pausa entre vueltas y 1 h de almuerzo; sin "base" de espera. Las clínicas "solo si
  llaman" se meten en la vuelta en curso. Si a un mensajero le sobran más de 2 h, la página avisa qué ajustar.
  Los mensajeros se llaman por color (`MENSAJEROS`: Rojo, Azul, Morado, Verde). Datos en `lib/messengerData.ts` (página y PDF).
  Botón "Instrucciones para mensajeros" → `clientes/mensajeros/instrucciones` (route, mismo permiso) descarga el PDF
  `components/MessengerInstructionsPdf.tsx`: reglas de la ruta, beneficio `BONO_PAQUETE` ($1.500 por paquete NO agendado;
  paquete = todo lo de una clínica en una visita), la ruta de cada mensajero y hoja de registro a firmar (pago manual por ahora).
- "Armar mapa" (`app/(lab)/clientes/mensajeros/armar/`, permiso `rutas.editar`: ADMIN y COMERCIAL): el comercial arma a mano la
  ruta de cada mensajero (Rojo, Azul, +) tocando clínicas en orden (lista con todas las sedes, o el mapa); las sin ubicación se
  ubican tocando el mapa (`actions/geo.ts: setBranchLocation`). Al confirmar ("¿Quieres eliminar el mapa anterior y dejar
  este?") se guarda en `LabSetting "rutas-mensajeros"` (`lib/manualRoutes.ts`, `actions/manualRoutes.ts`) y reemplaza al
  automático en el Plan, el PDF y el Día a día (`planFor`: manual si existe, si no `calcular`). Ruta en el orden dado, sin
  reordenar (`rutaEnOrden`, `planManual`); las demás clínicas con muestras quedan "por pedido" de la zona más cercana.
  "Volver al automático" borra el mapa armado. Una sede SIN ubicación no entra al plan (por eso Jeipets no salía).
- "Día a día" del mensajero (`app/(lab)/dia-a-dia/`, `lib/routeDay.ts`, `actions/routeDay.ts`, modelo `RouteVisit`; permiso
  `diaadia`: ADMIN y DOMICILIARIO; el color del mensajero se guarda en una cookie del celular):
  su ruta de hoy sale del Plan de mensajeros con los valores por defecto (2 mensajeros, umbral 6) y su horario; los pedidos
  del Portal Vet de su zona se ponen en la parada de esa clínica o como parada extra después de la actual. En cada parada:
  "Llegué" → ruta fija: registrar muestras ahí mismo (`QuickPickupForm` con `registerVisitSample` → `lib/createLabOrder.ts`,
  lo mismo que usa "Nueva muestra") / "No tenían" / "Me piden que espere"; pedido del portal: confirmar con el doctor cada
  muestra ("Doc, ¿esta es la de Luna?") → `markPickedUp`, o "No estaba lista". La parada se cierra a mano ("Siguiente
  parada") y queda en `RouteVisit` (`unscheduled` = muestras sin pedido previo = beneficio `BONO_PAQUETE`); "Entregué en el
  laboratorio" (result LAB) cierra la vuelta. "Nueva muestra" sigue en el menú para registrar fuera de la ruta.
  "Devolverme a…" (`reopenLastStop`): reabre la última parada cerrada de la vuelta con motivo obligatorio
  (`RouteVisit.reopenedAt/reopenReason`); esa visita deja de contar (ni hecha ni beneficio), la parada vuelve a ser la actual
  con sus muestras ya registradas, y si era "No estaba lista" el pedido vuelve a PENDIENTE (`reopenNotReady`).
- Jornada de los mensajeros (`lib/jornada.ts`, modelo `WorkEvent`, `actions/routeDay.ts: workEvent`): en el Día a día
  (`app/(lab)/dia-a-dia/Jornada.tsx`) tocan Comenzar jornada → Tomar descanso / Retomar jornada → Terminar jornada (hora
  del servidor; transiciones en `NEXT`). La ruta solo se ve en jornada; las acciones de la ruta lo validan en el servidor
  (`onDuty`). `/jornada-mensajeros` (Comercial, Michel y Guillermo: `canSeeBonos`): por día y mensajero inicio, descansos,
  fin, horas trabajadas (sin descansos) y estado ("No ha comenzado" hoy para los DOMICILIARIO sin marcar; "No terminó" =
  día pasado sin Terminar, cuenta hasta el último toque). Filtro hoy/ayer/semana/mes/rango + mensajero
  (`lib/jornadaRange.ts`) y descarga en Excel .xlsx (`lib/jornadaExcel.ts`, exceljs: hojas Resumen y Detalle) con el mismo filtro. Salen TODOS los días del periodo por mensajero (`jornadasCompletas`; los no trabajados en cero). Horas extra = trabajado por encima de 7 h al día (`JORNADA_MIN`, `extraMin`), con total. Recargos (`surcharges`, minuto a minuto en hora de Colombia): nocturna 7 pm–5 am (`nightMin`), dominical las 24 h del domingo (`sundayMin`), y las dos a la vez (`sundayNightMin`); resaltadas (morado/azul) en página y Excel y sumadas en el Resumen. Datos ficticios de prueba: `WorkEvent.id` empieza por "demo-".
- Muestras en camino (`lib/transit.ts`, pedido del Dr. Marcelo): lo que registra un DOMICILIARIO (Día a día o Nueva
  muestra) nace `Order.inTransit` (`lib/createLabOrder.ts`); también cuentan los pedidos del Portal Vet ya recogidos que
  siguen SOLICITADA. Hasta que `arrivedAt` se llene sale una alerta roja arriba en el LIMS para el personal del lab
  (`components/TransitAlert.tsx`, consulta `/api/transit` cada minuto; urgente a las 2 h, `URGENTE_MIN`), etiqueta "En
  camino" en /muestras y aviso en la muestra. Solo el Dr. Marcelo y la Dra. Steffany marcan "Llegó" (y Natalia Sandoval; `ARRIVAL_EMAILS`,
  `actions/transit.ts: markArrived`; si estaba SOLICITADA queda RECIBIDA); "Marcar muestra recibida" también la quita, y
  si el lab la pone EN_PROCESO deja de estar en camino. La llegada confirma el paquete en el beneficio de mensajeros.
- Beneficio de los mensajeros (`lib/bonus.ts: monthBonus`, `/beneficio-mensajeros`, `actions/bonus.ts`, modelo `BonusPayment`):
  se paga por mes. Paquete = `RouteVisit` con `unscheduled` y sin `reopenedAt`. Estado según sus órdenes: CONFIRMADO (alguna
  EN_PROCESO/COMPLETADA, se paga `BONO_PAQUETE`), POR_CONFIRMAR (todas RECIBIDA: el mensajero las registra como recibidas en la
  calle), ANULADO (órdenes borradas). "Marcar como pagado" guarda la foto (paquetes, valor, quién) por mensajero y mes; si
  después se confirman más se ve la diferencia y "Actualizar pago". CSV del mes. Lo ven Michel, Guillermo y rol COMERCIAL
  (`canSeeBonos`: middleware, menú y página). El mensajero ve su acumulado del mes en la franja del Día a día.
- Recogidas con garantía (`lib/pickups.ts`, modelo `Pickup`, `Order.pickupId`): cada solicitud del Portal Vet va en una
  recogida. Garantía = pedido + 1 h 30 (`deadline`, solo pidiendo en `HORARIO_GARANTIA`; fuera = null, sin garantía). Con una
  recogida PENDIENTE de esa sede, lo nuevo se suma a ella; si no, solo 1 h después de la última solicitud de esa sede
  (`nextAllowedAt`). Con recogidas activas el portal usa `components/QuickPickupForm.tsx` (formulario corto: mascota,
  especie en botones, edad, tutor, "Más datos" opcional; exámenes destacados en botones de un toque = personalizados de la
  clínica + los 10 más pedidos en 90 días, el resto en "Ver todos" con buscador) con la casilla obligatoria "la muestra ya
  está lista"; sin ellas, el `OrderForm` de siempre. Laboratorio: panel arriba de
  /muestras (`PendingPickups`, permiso `muestras.crear`) con "Recogida" / "No estaba lista" (`actions/pickups.ts`); marcar la
  orden RECIBIDA también la marca recogida. Tarde → `markPickedUp` pone 50 % (`DESCUENTO_TARDE`, PORCENTAJE) en todos los
  exámenes de sus órdenes y lo anota en `Order.notes`. NO_LISTA pierde la garantía; al volver a pedir, sus órdenes pasan a la
  recogida nueva. La clínica ve el seguimiento en el inicio del portal (`PickupTracker`). Se activa POR CLÍNICA: botón
  "Activar plataforma de promoción" en `/clientes/[id]` (`PlatformToggle`, `actions/clinicPlatform.ts`, permiso
  `clientes.plataforma`: ADMIN y COMERCIAL) → `Clinic.pickupsEnabled` (+ quién y cuándo); `pickupsEnabled()` lo lee. Sin
  activar, la clínica sigue con la solicitud de siempre. `RECOGIDAS_PARA_TODAS = true` la activaría para todas. Tabla con RLS.
  Clínica de demostración (`DEMO_CLINIC_ID` = Clínica Prueba123, sin cobro): su portal tiene "Eliminar prueba" (`resetDemo`),
  que borra sus órdenes, recogidas y las visitas de los mensajeros a ella.
- Solicitudes del portal: crean un `Order` con `source = "PORTAL"` y `status = "SOLICITADA"`
  (el lab aún no tiene la muestra); el staff la ve en `/muestras` y la pasa a `RECIBIDA`. El
  formulario de ingreso es el mismo componente para staff y clínicas
  (`components/OrderForm.tsx`) — si se agrega un campo, se agrega para ambos.
- `app/(lab)/` — LIMS interno para el staff del laboratorio (Panel/Dashboard, Muestras,
  Clientes, Usuarios). Requiere sesión de staff (no CLINIC).
- `app/(auth)/` — login y registro.
- **Dos sesiones separadas** (`lib/auth.ts`): el LIMS usa `authOptions` (`/api/auth`, cookie por defecto, solo provider
  "staff") y el Portal Vet `portalAuthOptions` (`/api/portal-auth`, cookie `PORTAL_SESSION_COOKIE` de
  `lib/sessionCookies.ts`, provider "clinic"). Estar conectado en uno no da acceso al otro y conviven en el navegador.
  Páginas/acciones del portal: `getServerSession(portalAuthOptions)`; rutas compartidas (PDF, fotos, sedes):
  `getAnySession()`. El portal inicia/cierra sesión con `lib/portalAuthClient.ts` (next-auth/react solo habla con
  /api/auth). No volver a una sola sesión para los dos.
- `middleware.ts` — controla el acceso por rol: `CLINIC` va a `/portal-vet/dashboard`; el
  personal interno entra a las rutas de `(lab)` según sus permisos. Revisar aquí antes de
  tocar rutas protegidas.
- `lib/permissions.ts` — fuente única de permisos por rol (`can(role, permiso)`), usada por
  middleware, `Sidebar`, páginas y server actions. Roles internos: `ADMIN` (todo),
  `STAFF` = microbiólogo (todo menos Usuarios), `LABORATORIO` (Dra. Steffany y Natalia, 23/12/2026: procesar, resultados,
  eliminar muestras, rangos, inventario/recetas, clientes y marcar "Pagado"; SIN ventas: ni Caja, Facturación, Cuentas por
  cobrar, Descuentos, Lealtad, Promociones, Pipeline, Usuarios, ni deuda/crédito/saldo a favor de clientes = permiso
  `clientes.dinero`), `COMERCIAL` (Panel, Muestras en consulta,
  Nueva muestra, Clientes) y `DOMICILIARIO` (Muestras en consulta y Nueva muestra). Al
  agregar una ruta o acción nueva, mapearla ahí; no volver al chequeo `role !== "CLINIC"`.
  `INACTIVO` = usuario cerrado (sin permisos; se conserva para el historial de sus órdenes, se reactiva en Usuarios):
  `authorize` lo rechaza y el callback `jwt` vuelve a leer el rol de la base en cada sesión, así que también pierde una
  sesión ya abierta (`getStaffSession` lo trata como sin sesión; el layout del LIMS lo saca).

## Datos y dominio del negocio

- `prisma/schema.prisma` — modelos: `User` (roles ADMIN/STAFF/CLINIC), `Clinic`, `Order`
  (una muestra/orden con paciente, dueño, clínica), `OrderExam` (examen dentro de una
  orden), `ExamTemplate`/`ExamSection`/`ExamField` (catálogo de exámenes y sus campos de
  resultado con rangos de referencia canino/felino), `ExamResult` (valor capturado por
  campo).
- Catálogo de exámenes: la fuente de verdad comercial es **LISTA_DE_PRECIOS_PETS_AND_LAB_v3.xlsx**
  (hoja "Claude", 102 exámenes con área, muestra, entrega y precio). Se aplicó con
  `scripts/update-catalogo-precios-v3.ts` (concilia en su lugar: renombra/ajusta campos de los que
  siguen, retira con `active = false` los que ya no están, crea los nuevos y los 21 perfiles; todo
  en una transacción, sin `--apply` es un ensayo que revierte). Los perfiles (área "Perfiles") se
  arman copiando los campos de sus exámenes componentes con `lib/composeTemplate.ts` (lo mismo que
  usan las Promociones); el "Hemograma" de los perfiles es el "Hemograma Completo con Recuento de
  Reticulocitos". Si cambia un examen componente, `--rebuild-perfiles` rearma los perfiles (solo si
  ninguno tiene órdenes). La página pública `/servicios` lee los exámenes activos de la base en
  cada visita (no hay lista fija que mantener). Ojo: ninguna página puede consultar la base en el
  build (prerender estático) — el build de Vercel falla; usar `dynamic = "force-dynamic"`. `ExamTemplate.description` guarda el "Incluye" y se muestra en `OrderForm`. El "Hemograma Simple /
  Proteínas Plasmáticas" es exactamente el Completo sin reticulocitos (reticulocitos: "% corregido",
  canino 0 – 1.5, felino 0 – 1); si cambia el Completo, `scripts/unificar-hemogramas.ts` los vuelve a
  igualar (y ajusta los reticulocitos de los perfiles). Hay un
  solo hemograma para canino y felino (rangos de ambas especies en el mismo campo); el "fuera de
  rango" se evalúa con el rango de la especie de la orden. Exámenes nuevos sin rango de referencia
  en la base (hay que pedírselo al laboratorio): CK, Fructosamina, Creatininuria. "Globulinas" es un examen maestro calculado (proteinas_totales-albumina, sin precio de lista) para armar perfiles junto
  con Proteínas Totales y Albúmina; las globulinas de los perfiles Básico Canino/Felino e Integral están ligadas a él. Ácidos Biliares tiene dos casillas
  (Preprandial y Postprandial, cada una con su rango por especie; la tabla de referencia sigue al final).
- `prisma/seed.ts` y `scripts/import-catalogo-v6.ts` están **desactualizados**: el catálogo v6 (66
  exámenes, de `catalogo-pets-lab/catalogo-examenes.json`) ya no coincide con la base.
  `import-catalogo-v6.ts` borra todo `ExamTemplate`/`Order` antes de re-importar —
  **destructivo**, no correrlo: se perderían los cambios de la lista v3, los perfiles y las
  órdenes. `ExamField.key` guarda el id del parámetro en el catálogo (ej.
  `hematocrito`); `ExamField.calcFormula` referencia esos `key`, no nombres. El evaluador
  general de fórmulas vive en `catalogo-pets-lab/calculos.ts` (`evaluar`) y lo usa
  `ExamResultForm.tsx` — no reescribir la lógica de evaluación ahí, importar de ese
  módulo. La carpeta `catalogo-pets-lab/` se regenera completa si el Excel maestro
  cambia; no editar sus archivos a mano. No asumas que `seed.ts` refleja el estado
  actual sin confirmarlo contra la base.
- Promociones (`app/(lab)/promociones/`, `actions/promotions.ts`, permiso `promociones`: ADMIN
  y COMERCIAL): una promoción es un `ExamTemplate` con `isPromotion = true` y área
  "Promociones", creado copiando secciones/campos/fórmulas y sumando la receta de los exámenes
  elegidos (`PromotionComponent` registra cuáles). Si dos componentes comparten un `key`, el
  repetido se renombra (`key__2`) porque las fórmulas se resuelven por `key` en todo el examen.
  Eliminar: se borra si no tiene órdenes; si ya se usó, `active = false` (retirada). Toda
  consulta de exámenes para órdenes nuevas debe filtrar `active: true`. Ojo: el importador del
  catálogo borra todos los `ExamTemplate`, promociones incluidas. `ExamTemplate.price` (opcional,
  hoy solo se edita en Promociones) se copia a `OrderExam.price` al crear la orden
  (`lib/orders.ts: examsWithListPrice`); después Caja lo edita por orden sin tocar el de lista.
- Precios de lista (`app/(lab)/precios/`, `actions/prices.ts: setExamPrices`; solo `lib/permissions.ts: PRICE_EMAILS` = Michel y
  Guillermo, en middleware, menú, página y acción; agregar ahí a Juan José cuando tenga usuario): todos los exámenes activos
  (catálogo, perfiles, promociones, personalizados) con `ExamTemplate.price` editable en línea, ajuste por % de los filtrados
  (borrador) y guardado en bloque. Cada cambio queda en `ExamPriceChange` (sin relación, sobrevive al examen). Solo afecta
  órdenes nuevas.
- Descuentos por cliente (`app/(lab)/descuentos/`, `actions/discounts.ts`, `lib/discounts.ts`, modelo `ClinicDiscount`; permiso
  `descuentos`: ADMIN y COMERCIAL): % para un cliente en todos los exámenes o en ciertas áreas (`areas` vacío = todos),
  entre `startDate` y `endDate` (AAAA-MM-DD Colombia, inclusive). Se aplica solo como descuento PORCENTAJE en el
  `OrderExam` al crear la orden (staff y Portal Vet, `examsWithListPrice(templateIds, clinicId)`) y al cambiar/agregar
  un examen (fecha de la orden); si aplican varios, gana el mayor. "Ya pagó" registra el neto. Nueva muestra muestra el
  total con descuento. Crear/borrar uno no toca órdenes ya registradas; Caja lo puede ajustar después.
- Club Pets & Lab (lealtad, `lib/loyalty.ts`): cortes quincenales 1–15 y 16–fin (Colombia) = dos oportunidades por mes.
  Por corte se cuentan PACIENTES distintos (nombre+especie+tutor, sin SOLICITADA, sin Pets & Pets), no se suman los cortes:
  Bronce 10–15 = 10%, Plata 16–25 = 20%, Oro 26+ = 25%. El MEJOR nivel de los dos cortes del mes da un `ClinicDiscount`
  (`source = "LEALTAD"`, `loyaltyPeriod` = AAAA-MM del mes en que se ganó) para TODO el mes siguiente (1 al último día),
  todas las áreas: el cierre del 1er corte lo crea y el del 2º lo sube si mejoró (`ensureLoyaltyClosed`). Candado/historial
  en `LabSetting "loyalty:<AAAA-MM-1|2>"`. Lo llaman el cron `api/cron/lealtad` (05:10 UTC), `/lealtad`, `/descuentos` y
  `discountsFor` (cada orden nueva). Empieza el 1 nov 2026 (`PROGRAM_START`), sin retroactivos. Barra en el Portal Vet
  (`components/LoyaltyCard.tsx`, también corta en Nueva solicitud); dashboard `/lealtad` (permiso `descuentos`) con ranking,
  "a punto de subir" (WhatsApp) e historial. En /descuentos salen como "⚡ Automático" con filtros.
- Pacientes (`app/(lab)/pacientes/`, permiso `muestras.ver`): no hay tabla Patient; se listan agrupando las
  órdenes por paciente + especie + tutor + clínica (datos de la más reciente). Los datos se corrigen por
  muestra con "Editar datos" (`actions/orderInfo.ts`, `OrderInfoEditor.tsx`, permiso `muestras.crear`):
  paciente, especie, raza, edad, sexo, tutor, clínica, sede y veterinario; anota antes → después en
  `Order.notes`. No deja cambiar a una clínica que no pueda pedir sus exámenes (personalizados).
- Eliminar una muestra (`actions/deleteOrder.ts`, `muestras/[id]/DeleteOrderButton.tsx`, permiso `muestras.eliminar`:
  solo ADMIN): diálogo con motivo obligatorio (≥10 caracteres). Antes de borrar se guarda `DeletedOrder` (quién,
  cuándo, por qué, totales y `snapshot` con exámenes y resultados); se ve en `/muestras/eliminadas`. Borra en cascada
  exámenes/resultados/fotos y sus archivos del Blob; el inventario ya consumido no se devuelve.
- Corregir los exámenes de una muestra (`actions/orderExams.ts`, `muestras/[id]/ExamChanger.tsx`): AGREGAR = permiso
  `muestras.crear`; CAMBIAR y QUITAR = solo `lib/permissions.ts: EXAM_CHANGE_EMAILS` (Michel, Guillermo, Dra. Steffany, Natalia Sandoval; agregar a Juan
  José cuando tenga usuario), `canChangeExam`. Cambiar sirve aunque el examen ya esté completado (el lab terminó haciendo otro):
  mismo `OrderExam` (conserva comentarios, fotos y PDF), precio = el de lista del nuevo con el descuento del cliente; los
  resultados con el mismo `key` pasan al nuevo examen. Completado con resultados capturados → vuelve a PENDIENTE (lo pasado queda
  de borrador) y se devuelve su inventario; completado con PDF subido → sigue completado y el inventario cambia a la receta del
  nuevo. `amountPaid` se conserva; si queda pagado de más, el sobrante pasa al saldo a favor del cliente. Si ya estaba
  facturada, avisa que hay que ajustar en Siigo. Quitar (también ya completado, si quedan otros): borra resultados, fotos y PDF, devuelve el inventario y lo pagado pasa al
  saldo a favor (lo pagado con saldo a favor vuelve achicando su USO). Todo se anota en `Order.notes`.
- Exámenes personalizados (`app/(lab)/personalizados/`, `actions/customExams.ts` + `lib/customExam.ts`,
  permiso `personalizados`: ADMIN, STAFF y COMERCIAL): como una promoción (`isPromotion = true`, copia de secciones con `composeSections`,
  `PromotionComponent`; precio y eliminar con las acciones de promociones) pero con nombre, categoría
  (`area`) y precio propios, `isCustom = true` y visibles solo para sus clínicas (`ExamTemplate.clients`).
  Componentes: exámenes simples (no Perfiles, promociones ni personalizados). Toda consulta de exámenes
  para órdenes debe usar `lib/catalog.ts: catalogWhere(clinicId)` / `assertOrderableTemplates`; en
  /muestras/nueva `OrderForm` los muestra solo al elegir su clínica; nunca en /servicios ni /promociones.
  Las secciones copiadas se llaman "<examen> — <sección>": `isDescriptiveSection` las evalúa como en el
  examen original.
  Botón "Editar" (`EditCustomExam.tsx` → mismo `NewCustomExamForm`, `updateCustomExamCore`): nombre/categoría/precio/clientes se
  cambian en el mismo examen; si cambian los exámenes incluidos, sin órdenes se rearma en su lugar y con órdenes se crea
  una versión nueva y la anterior queda `active = false` (sus resultados apuntan a sus campos).
- Un `OrderExam` se completa de dos formas: (a) capturando resultados campo por campo en
  el formulario (`app/(lab)/muestras/[id]/ExamResultForm.tsx`), o (b) subiendo un PDF ya
  hecho externamente. El botón "PDF" de la orden genera un reporte combinado que fusiona
  (con `pdf-lib`) el reporte generado de los exámenes con resultados capturados + las
  páginas de cada PDF subido (`lib/reportPdf.ts`, usado por ambas rutas de PDF). Un examen puede
  tener las dos cosas (se puede subir PDF también a uno ya completado): salen sus resultados y
  además las páginas del PDF. El PDF va **directo del navegador a Blob** (`@vercel/blob/client`
  `upload`, token en `api/upload/[examId]/token`, hasta 50 MB) y luego se registra con POST JSON
  `{url, name}` a `api/upload/[examId]` (verifica con `head` que sea un PDF de
  `uploads/<examId>/`). No volver a mandar el archivo por la función: Vercel corta a 4.5 MB.
  Eliminar el PDF deja el examen completado si tiene resultados capturados; si no, vuelve a pendiente.
- Reporte por partes de perfiles/promociones/personalizados (`lib/reportParts.ts`, `muestras/[id]/PartsReport.tsx`): las secciones se
  agrupan en partes (Hemograma, Química sanguínea, Coagulación, Coprológico, Orina o el examen de origen) y se emite PDF
  (`api/pdf/exam/[examId]?parts=A|B`, solo personal) o WhatsApp (`/r/<token kind "p">`, id `<examId>~<índices>`, `actions/shareParts.ts`)
  solo de las elegidas, con lo GUARDADO aunque el perfil siga pendiente (excepción a "un borrador nunca sale": lo decide el
  personal). Sin PDF adjunto ni comentarios/fotos generales del perfil. Solo se pueden elegir partes con datos guardados.
- Equipo de química A15 (`lib/a15.ts`, `muestras/[id]/A15Import.tsx`, botón "Cargar resultados del A15" en la muestra si tiene
  parámetros del equipo): se pegan/suben capturas de "Resultados muestra"; se leen en el navegador con tesseract.js. `cleanForOcr`
  invierte las filas SELECCIONADAS (fondo azul, letra blanca) y quita la cuadrícula. Si hay encabezado (Técnica … Conc.) se lee
  por columnas (`a15Columns`/`a15CellsByColumns`: el valor es Conc., no Abs; el nombre se relee en su celda si va en 2 renglones);
  si no, el primer número tras el tipo. Cada valor: lectura de la línea + solo-dígitos a 2 escalas + dígito por dígito, validadas
  con el conteo de caracteres de la celda (`glyphSpans`/`pickReading`; dígitos pegados → sin conteo); sin mayoría, amarillo
  "Revisar". Sin encabezado, `inferA15Columns` deduce las columnas de las filas. Una técnica reconocida siempre sale (vacía si no
  se leyó). Homologación de nombres = `A15_TECHS` + cambios en `LabSetting "a15-map"` (`lib/a15Map.ts: getA15Techs`), página
  `/a15` (permiso `resultados.editar`) y botón "Homologar" en la ventana para técnicas "Sin homologar". `A15_DERIVED`: si el
  equipo da UREA y no BUN se pasa BUN = urea ÷ 2,14 (en Petslab la urea es calculada). Banco de pruebas con variantes de
  captura (azul/blanco/zoom/sin encabezado/recortada): mismo flujo en Node con tesseract.js + pngjs, fuera del repo. `A15_TECHS` = técnica del equipo
  → `ExamField.key`; albúmina/proteínas/globulinas vienen en g/L y se pasan a g/dL. "Pasar a los exámenes" lanza `A15_EVENT`
  y cada `ExamResultForm` abierto llena sus campos con ese key (no los calculados ni los completados sin "Editar"; nunca
  Citoquímico/orina). No guarda: se revisa y se da Guardar. A/G y BUN/Creatinina del equipo no se usan.
- Borrador (`actions/orders.ts: saveExamDraft`, botón "Guardar borrador"): guarda `ExamResult`/`structured` de un
  examen **pendiente** sin completarlo (sin inventario, sin validaciones de cierre; RECIBIDA → EN_PROCESO). Un
  borrador nunca sale en un PDF (`lib/reportPdf.ts` vacía los pendientes); se descarta si el examen se cambia por
  otro o se resuelve subiendo un PDF. Pestañas: `muestras/[id]/ExamTabs.tsx` (un examen por pestaña, todos montados
  para no perder lo digitado) y `components/OpenSamplesBar.tsx` en el layout del LIMS (muestras abiertas en
  localStorage; avisa si hay cambios sin guardar, `lib/unsavedWork.ts`, al usar un enlace interno o cerrar).
- Secciones de texto libre (Morfología y Observaciones del hemograma, Hemoparásitos/gota gruesa,
  Extendido de Sangre Periférica, Citología de Piel, Citología Conjuntival, Citología de Masa (y Masa Adicional), Conclusión de Citología de Líquidos, secciones "Interpretación", Citología de Efusión, Test de Héller y Wright de orina y heces, Observaciones del Raspado de Piel — también dentro de los perfiles) se muestran
  solo como Parámetro + Descripción, con filas altas, en el formulario y en el PDF. La lista vive en
  `lib/sections.ts: isDescriptiveSection` (por nombre de sección o de examen); agregar ahí las nuevas.
- Sugerencias de Morfología y Observaciones del hemograma (`lib/hemogramSuggestions.ts`, `components/HemoSuggestions.tsx`, bajo
  cada casilla linea_roja / linea_blanca / serie_plaquetaria / hemoparasitos en `ExamResultForm`, también en perfiles): verde =
  frases calculadas con los valores vs. el rango de la especie/edad (anemia y grado, índices, leucocitosis, neutrofilia,
  desviación a la izquierda, trombocitopenia…; hemoparásitos negativo según especie); gris = hallazgos del extendido
  (cruces + → ++ → +++ → quitar). Solo editan el texto; el doctor decide y guarda.
- Rangos de referencia (`app/(lab)/rangos/`, `actions/ranges.ts`, permiso `rangos`: solo ADMIN —
  el jefe médico Marcelo Valencia es ADMIN): lista los exámenes maestros (activos, no perfiles ni
  promociones) y edita refCanine/refFeline (y los nombres: "Renombrar" parámetro → `updateFieldName`, "Renombrar examen" → `updateExamName`, que
  también ajusta las secciones "<examen> — …" de perfiles/promociones y el "Incluye" de personalizados). Cada parámetro copiado (perfiles, promociones, Hemograma
  Simple, Bilirrubinas Diferenciadas, Electrolitos, TPT+TP, PCR combinados) tiene
  `ExamField.sourceFieldId` → su parámetro maestro; guardar en el maestro actualiza todas las copias.
  Las copias no se editan aparte. Vínculos creados con `scripts/vincular-rangos.ts` (idempotente;
  correrlo de nuevo si se crea un perfil/examen derivado fuera de Promociones). `composeSections`
  liga solas las promociones nuevas. "Hemograma 0 - 2 Meses", "Hemograma 2.5 - 3 Meses" y "Hemograma 4 - 6 Meses" son maestros
  aparte (copia del Completo, rangos propios). Si la orden es de un cachorro (Order.age ≤ 6 meses, `lib/ageRanges.ts`),
  el hemograma de adulto —también dentro de perfiles y el Simple— toma los rangos del hemograma de su edad (mismo `key`)
  en el formulario, el "fuera de rango" y el PDF (sin tocar la base; sale una nota). Cambiar un rango no recalcula el "fuera de rango" de
  resultados ya guardados.
- Coprológico = resultado estructurado, no por campos (`lib/coprologico.ts`, formulario
  `components/CoproForm.tsx`, PDF `CoproPdf` en `components/PdfReport.tsx`): macroscópico con selectores
  + foto de la muestra (`ExamPhoto.role = "COPRO_MACRO"`, una sola, circular en el PDF), tabla
  "Examen microscópico" de 2 columnas (microbiota, glóbulos rojos, restos, leucocitos, levaduras,
  protozoarios, otros con *cursiva*, técnica de flotación = parásito + HPG), técnica, nota fija y
  observaciones. Se guarda en `OrderExam.structured.copro`. El examen y los perfiles que lo incluyen
  tienen una sección marcador "Coprológico" sin campos (`scripts/coprologico-estructurado.ts`).
  Coproscópico = exactamente lo mismo + tabla "Coproscópico" (pH 4–9, almidones, grasa, sangre oculta,
  Wright/Gram con frase automática) en `structured.coproscopico` (`components/CoproscopicoFields.tsx`);
  el Coprológico no lleva esa tabla. Sección marcador "Coproscópico"
  (`scripts/coproscopico-estructurado.ts`; la de "Sangre Oculta en Heces" se llama "Sangre Oculta").
  Coprológico Seriado (`lib/coproSeriado.ts`, $30.000): 3 secciones "Muestra N — Coprológico"; un examen puede tener
  varios bloques de coprológico: el 1 va en `structured.copro` y el resto en `structured.coproSerie` (`readCoproAt`),
  foto por bloque (`coproPhotoRole`: COPRO_MACRO, COPRO_MACRO_2…) y `fecha` de la muestra (opcional) en cada bloque.
- Parcial de Orina = resultado estructurado (`lib/orina.ts`, `components/OrinaForm.tsx`, `OrinaPdf` en
  `PdfReport.tsx`), en `structured.orina`; sección marcador "Parcial de Orina" en el examen y en los
  perfiles Renal Completo, Diabético, Geriátrico e Integral (`scripts/orina-estructurado.ts`). Método
  de recolección y tirilla obligatorios. Las listas son sugerencias: se puede digitar otro valor
  (`FreeSelect` de `CoproForm.tsx`; `readOrina` acepta cualquier texto). Referencias por especie (texto + qué es normal / mín-máx, que
  define la negrita) en `LabSetting` "orina" (`lib/settings.ts: getOrinaConfig`), editables en /rangos; no fijarlos
  en el código. El ratio proteína/creatinina (UPC) se quitó del examen (18/12/2026): no sale en el formulario, el PDF ni
  /rangos (`upcValue` y los cortes quedan en `lib/orina.ts` sin usar). Reactivos = items de Inventario con lote y vencimiento; con lote vencido no se
  valida (chequeo en cliente y en `saveExamResults`, con los datos del inventario).
- PCR (área "PCR", `scripts/agregar-pcr.ts`, lista de precios PCR 2026: paneles felino/canino y pruebas individuales): los
  procesa un laboratorio externo; cada examen tiene solo la sección de texto "Resultado PCR" (un campo "Resultado") y se
  le sube el PDF del laboratorio. Los PCR viejos del área "PCR Veterinaria" quedaron retirados (`active = false`).
- Tablas de referencia fijas al final de un examen (ej. Ácidos Biliares: preprandial/postprandial
  por especie; SDMA: Normal / Elevado / Probabilidad de enfermedad renal + nota de hemólisis), en formulario y
  PDF: `lib/referenceTables.ts`, por nombre de examen (con `note` opcional). SDMA creado con `scripts/agregar-sdma.ts`.
- Logo de la clínica en sus reportes (`Clinic.logoUrl` + `brandPrimary`/`brandAccent`; permiso `clientes.logo`: ADMIN y
  COMERCIAL): en `/clientes/[id]` ("Logo para reportes") y opcional en Nueva clínica, con `components/ClinicLogoPicker.tsx`.
  El navegador recorta los márgenes blancos, reduce a ≤600 px PNG (≤850 KB, límite de 1 MB de las server actions), detecta
  los colores (`lib/brandColors.ts: detectBrandColors`: principal = el más oscuro de los dos tonos dominantes, se oscurece
  hasta leerse con texto blanco; acento = el otro) y avisa si el fondo tiene color o dibujos. Se guarda con
  `actions/clinicLogo.ts` / `lib/clinicLogo.ts` en Blob privado (`logos/`); se ve en la ficha por `api/clinics/[id]/logo`.
  PDF: `lib/reportPdf.ts: clinicBrand` lee el logo y pasa `brand` a `PdfReport`; con marca, encabezado blanco con el logo de
  la clínica + "Aliado estratégico en diagnóstico" con el logo de Pets & Lab, sus colores en títulos/fondos/bordes y pie
  "Procesado por Pets & Lab". Firmas y colores de fuera de rango no cambian. Sin logo (o si no se puede leer) = diseño de
  siempre. Los estilos del PDF salen de `makeStyles/makeCopro/makeOrina(paleta)` vía `usePdfStyles()`: un componente nuevo
  del PDF debe tomarlos de ahí, no de una constante del módulo.
- Al final de cada examen de una orden hay "Comentarios y fotos" (`ExamNotes.tsx`):
  `OrderExam.comments` y `ExamPhoto` (blob privado, subida en `api/upload/[examId]/photos`, se
  sirve por `api/photos/[photoId]`). Se pueden editar aunque el examen esté completado. El
  navegador comprime las fotos a JPEG ≤1600 px antes de subirlas (límite de 4.5 MB de Vercel).
  Salen en el PDF debajo de los resultados, también para exámenes resueltos con PDF subido.
  El PDF cierra con las firmas según la fecha (`components/PdfReport.tsx: segundaFirma`, `CAMBIO_FIRMA` = 2/12/2026, la más
  reciente entre el registro y el `completedAt` de sus exámenes), no la de quien procesó: antes de esa fecha, el Director de
  Laboratorio Dr. Marcelo Valencia Vargas (`public/firma-marcelo-valencia.png`) + el microbiólogo Anderson Yemin Angulo
  Valencia (`public/firma-anderson-angulo.png`, ya no trabaja: usuario INACTIVO); desde esa fecha, SOLO la Dra. Steffany
  Neiva Barrera (M.V.Z, Especialista en Laboratorio Clínico Veterinario, T.P. 51123, `public/firma-steffany-neiva.png`;
  pedido de Michel 18/12/2026: se quitó la de Marcelo). Así los reportes de antes del cambio no cambian de firma.
  Desde el 23/12/2026 se guarda quién guardó cada resultado (`OrderExam.completedByEmail/completedByName`, en
  `saveExamResults` y al subir PDF): si fue la Dra. Natalia Sandoval Sánchez (`NATALIA_EMAILS`, M.V.Z, Especialista en Laboratorio Clínico Veterinario, T.P. 48102,
  `public/firma-natalia-sandoval.png`) firma ella; si fue otro o no hay dato, Steffany. Desde el 23/12/2026 (`FIRMA_DOBLE`, pedido de Michel) van SIEMPRE las dos firmas, primero la de quien guardó (`firmantes`); antes de esa fecha, Steffany y Natalia solo si guardó alguno.
  El PDF usa Helvetica: no admite caracteres como "▲", "⁶", "₂", "≥" — usar ASCII/Latin-1 en
  nombres, unidades y rangos.
- Caja (`app/(lab)/caja/`, `actions/billing.ts`, `lib/billing.ts`): cada `OrderExam` tiene
  `price`, `discountType` (VALOR | PORCENTAJE), `discountValue`, `paymentTerm` (CONTADO |
  CREDITO), `paymentMethod` (EFECTIVO | TRANSFERENCIA) y `amountPaid`. `/caja` lista todos
  los exámenes solo con su parte de cobro, editable en línea, con totales en vivo. El
  estado Pagado/Parcial/No pagado que se ve en `ExamResultForm.tsx` y en el listado de
  `/muestras` **no se guarda**: se calcula siempre en el momento con
  `lib/billing.ts: computeNetPrice` + `getPaymentStatus` (precio neto vs. `amountPaid`). No
  reintroduzcas un booleano `paid` manual — ya se quitó a propósito a favor de este cálculo.
- Pago y entrega del resultado (`lib/payment.ts: orderPayment`, fuente única): la clínica solo ve el
  resultado (Portal Vet, `api/pdf/[orderId]`, `api/pdf/exam/[examId]`, `api/photos` → 402 si no) cuando la
  orden está **liberada**: algún pago (parcial basta), nada que cobrar (total 0) o clínica `noCharge`
  ("cliente sin cobro": solo Pets & Pets; solo ADMIN lo cambia en /clientes). El staff ve todo siempre.
  Módulo de pago arriba en cada muestra (`PaymentModule.tsx`): total/pagado/saldo y casilla "Pagado"
  (`actions/payments.ts: setOrderPaid`, permiso `pagos` = todo el personal) que pone `amountPaid` = neto
  en todos sus exámenes (o 0 al desmarcar) → el resultado se libera solo. "Ya pagó" también al registrar
  la muestra (`OrderForm paymentOption`, solo staff — excepción a "mismo formulario para ambos"). Al
  guardar/subir PDF en una orden sin pago sale la alerta de resultado retenido; en /muestras, "Retenido".
  Las órdenes anteriores al cambio se marcaron pagadas con `scripts/pagos-iniciales.ts`.
- Enviar resultado por WhatsApp (`muestras/[id]/WhatsAppButton.tsx`, junto a "PDF" de la orden y "PDF
  individual"): abre `wa.me/<número>` con un mensaje y un enlace firmado al PDF `/r/<token>` (`lib/shareLink.ts`,
  HMAC con NEXTAUTH_SECRET, vence en 60 días, sin sesión; `app/r/[token]/route.ts` vuelve a aplicar la regla de
  pago). WhatsApp no adjunta archivos desde un enlace, por eso va el link. Número = teléfono de la sede o de la
  clínica (`lib/whatsapp.ts` agrega el 57); editable al enviar y se puede guardar en la clínica. El WhatsApp es
  obligatorio en el registro del Portal Vet y al crear clínicas. Bloqueado si la orden está retenida por pago.
- Facturación (`app/(lab)/facturacion/`, `lib/invoicing.ts`, `actions/invoicing.ts`, CSV en `/facturacion/csv`; permiso
  `facturacion`: ADMIN y rol **CONTADOR**, que solo ve este módulo y entra directo ahí): órdenes con valor a cobrar,
  sin Pets & Pets (noCharge), agrupadas por cliente con nombre, NIT, teléfono, correo y dirección (de la clínica; sin
  clínica = particular a nombre del tutor). Se marcan facturadas con número (`Order.invoiceNumber/invoicedAt/
  invoicedByName`; una factura puede cubrir varias órdenes) y se puede deshacer. Pestañas Por facturar / Facturadas.
  `Clinic.billingEmail` = "correo de facturación" (para Siigo): por defecto el correo de la clínica; lo cambian la
  clínica (Portal Vet, inicio) y el personal (ficha de la clínica); se pide opcional en el registro.
- Siigo (`lib/siigo.ts`, `actions/siigo.ts`, `/facturacion/siigo` solo Michel y Guillermo: `canSeeFinance`, en middleware, página y acciones): credenciales de integración (usuario API +
  access key, NO la contraseña web) y valores por defecto (comprobante FV, equivalencias de pago Efectivo / Transferencia /
  Por cobrar → formas de pago de Siigo, vendedor, producto, impuesto,
  plazo, envío por correo) en `LabSetting "siigo"`, la llave cifrada con NEXTAUTH_SECRET. En Facturación, "Facturar en
  Siigo" (`invoiceInSiigo`): órdenes de una misma clínica → busca/crea el cliente (NIT, DV, dirección, ciudad DANE, correo
  de facturación) y emite la factura electrónica (un ítem por examen, precio neto; pagos según Petslab: lo pagado por
  `paymentMethod` y lo no pagado como por cobrar con el plazo); marca las órdenes con el número que
  devuelve Siigo. Header Partner-Id "PetsLab". Cliente sin NIT o dirección, o particular → consumidor final
  (`CONSUMIDOR_FINAL` = 222222222222, ya existe en Siigo); sin correo se factura a su NIT sin enviar correo.
  Emisión en `lib/siigoInvoicing.ts: invoiceOrders` (reserva las órdenes con `invoiceNumber = "EMITIENDO-…"` antes de
  llamar a Siigo para no facturar dos veces; si falla las libera). **Facturación automática**: Vercel Cron
  (`vercel.json`, 04:00 UTC = 11 pm Colombia) → `api/cron/facturacion` → `runAutoInvoicing`: UNA factura por cliente
  por día de registro con todo lo pendiente (particulares del día juntos a consumidor final); antes de las 10 pm solo
  factura días anteriores; exige `CRON_SECRET` si existe. Resultado de la última corrida en `LabSetting "siigo-auto-log"`
  (banner de Facturación). Comprobante FV-13, producto LABORATORIO (99993), vendedor 437. Siigo envía el correo solo,
  unos minutos después de que la DIAN acepta.
- Líneas de crédito y cartera (`lib/credit.ts`, `actions/credit.ts`, modelos `CreditLine` y `CreditPayment`, `Order.creditDays`):
  `/credito` solo Michel, Guillermo y Germán (`lib/permissions.ts: CREDIT_EMAILS` + `canManageCredit`, en middleware, menú y
  acciones): una línea por cliente, cupo 1–10 MM (saltos de 1 MM) y plazo 15 o 30 días; se cierra con `active = false`.
  Con línea activa, "A crédito" aparece en Nueva muestra (`OrderForm` payMode), en el módulo de pago de la muestra y en
  Caja (Plazo CREDITO); copia el plazo a `Order.creditDays` (null = contado) y pone `paymentTerm` CREDITO. Se elige cada vez
  (no es automático). Vence = fecha de la factura (o del registro si aún no se factura) + creditDays. Se deja pasar sobre
  cupo con aviso. Liberación: `orderPayment(exams, noCharge, { onCredit, inMora })` — a crédito se libera sin pago si el
  cliente no está en mora (alguna orden a crédito con saldo vencida); las rutas de PDF/fotos/WhatsApp usan
  `orderReleased`. `/cartera` (ellos + rol CONTADOR, `canSeeCartera`): quién debe, vencido, por vencer; abonos por cliente
  que se reparten en las órdenes a crédito más antiguas (`allocations` para anular). La clínica ve su estado de cuenta en
  el Portal Vet (`CreditStatement`). Siigo factura igual; lo no pagado va "por cobrar" con el plazo de la orden.
  Plazo QUINCENAL (`termDays`/`creditDays` = 0, `lib/creditTerms.ts`; piloto Manzanares desde 30/11/2026, cupo $1.500.000):
  vence por corte y no por factura (`quincenaDue`: registrado del 1 al 15 → paga el 16; del 16 a fin de mes → el 1 del mes
  siguiente; lo registrado hasta el 30/11/2026 va con el corte del 1–15/12 → 16/12/2026). Con línea quincenal activa toda orden nueva queda a crédito
  sola (`autoCreditDays`: Nueva muestra, Día a día y Portal Vet), salvo "Ya pagó". En mora = congelado: ninguna orden nueva
  pasa a crédito (cualquier plazo; `setOrderCredit`, Caja y `createLabOrder` lo bloquean) y los resultados a crédito quedan
  retenidos. Cupos de $500.000 a 10 MM en saltos de $500.000. `/cartera/[clinicId]` muestra "Cobros por fecha".
  Facturación quincenal: `runAutoInvoicing` NO factura a diario las órdenes `creditDays = 0`; emite UNA factura por
  cliente y corte la noche del último día del corte (15 o fin de mes, `invoiceDayOfCorte`), con vencimiento el día de pago.
  En `/facturacion` salen como "se factura sola el …" y no vienen marcadas (se pueden facturar a mano si hace falta).
  Plazo SEMANAL (`termDays`/`creditDays` = 7; IYAPI desde 7/12/2026, cupo $1.000.000): funciona igual que el quincenal
  (`isCorte`, `corteDue`) pero por semana: lo de lunes a domingo vence el lunes siguiente (`semanaDue`), se factura junto
  la noche del domingo y en mora desde el martes.
- Ventana de 1 día para clientes de CONTADO (`lib/payWindow.ts`, 10/12/2026): el resultado solo se libera con la muestra
  pagada COMPLETA (un abono parcial ya no basta, `lib/payment.ts: orderPayment`), a crédito al día, o si el lab/comercial
  tocó "Liberar resultado sin pago" (`Order.releasedUnpaidAt`, `actions/payments.ts: releaseUnpaid`, `canReleaseUnpaid`).
  Eso es deuda del día; si al día siguiente sigue sin pagar (lo del sábado tiene el domingo, `graceEnd`) el cliente queda
  bloqueado (`clinicDebts().blocked`): no se puede liberar nada sin pago hasta que pague. La deuda sale en /muestras ("Por
  cobrar", `UnpaidDebts`), ficha y listado de clientes, Nueva muestra (`OrderForm` debts), Día a día (aviso en la parada),
  la muestra (`DebtBanner`) y el Portal Vet. Se cobra marcando "Pagado" en cada muestra. En Siigo lo no pagado de contado
  va por cobrar a 1 día (sábado: 2).
- Recibos de caja automáticos en Siigo (`lib/siigoReceipts.ts`, modelo `SiigoReceipt`): al registrar/quitar un pago de
  órdenes YA facturadas ("Marcar pagado" → ¿Cómo pagó? en la muestra, Caja `updateBilling`, abonos de Cartera) se cuadra
  cada factura: saldo en Siigo vs. lo que Petslab dice que falta. Siigo debe más → recibo de caja RC-1 (DebtPayment,
  centro de costo PETSLAB 1002, forma de pago Efectivo Petslab 11071 = cta 11050505 o Transferencia Petslab 11072 =
  cta 11200502; `SIIGO_RC_DOCUMENT`/`SIIGO_COST_CENTER` en `lib/siigo.ts`). Petslab debe más → borra recibos de Petslab.
  Fallas quedan `ERROR` y el cron de facturación las reintenta. Siigo limita consultas (429): `api`/`freshToken` reintentan
  y el token se reutiliza 30 min. Las cuentas contables no se muestran en la interfaz.
  Las acciones nuevas devuelven `{ error }` (Next oculta el texto de los errores lanzados en producción).
- Saldo a favor del cliente (`lib/clinicBalance.ts`, `actions/clinicBalance.ts`, modelo `ClinicBalanceMove`; permiso `pagos` = todo el
  personal): plata que el cliente pagó de más o dejó abonada. Saldo = suma de movimientos: ABONO (+, con medio de pago y motivo),
  USO (−, pagó una muestra; `allocations` por examen) y DEVOLUCION (−). Se registra/devuelve/borra en la ficha del cliente
  (`ClinicBalancePanel`). Se usa en la muestra ("Pagar con saldo a favor" en `PaymentModule`: sube `amountPaid` con el medio del
  último abono, hasta donde alcance) o en bloque con "Aplicar a lo que debe" (`applyBalanceToClinic`, de la muestra más antigua
  a la más nueva; en /cobros y en la ficha). Quitar el pago de la muestra (`setOrderPaid` false), "Devolver al saldo" o eliminar
  la muestra borran su USO y la plata vuelve al saldo. Si la orden ya estaba facturada, el pago pasa a Siigo como recibo
  (`syncOrdersReceipts`); el abono en sí NO se registra en Siigo (anticipo: lo maneja contabilidad). Sale en /cobros (etiqueta y
  mensaje de WhatsApp), el estado de cuenta `/cuenta/<token>` y el inicio del Portal Vet. No se aplica solo a las órdenes nuevas.
- Cuentas por cobrar (`app/(lab)/cobros/`, `lib/receivables.ts`; acceso `canSeeCobros` = Cartera + laboratorio ADMIN/STAFF, en
  middleware y menú; casillas "Marcar pagadas" (`OrdersPayTable`, permiso `pagos`) = `setOrderPaid` de cada muestra):
  TODO lo que debe cada cliente (órdenes con saldo, sin Pets & Pets ni particulares) clasificado en A crédito / Entregado sin
  pago (`releasedUnpaidAt`) / Resultado listo retenido / En proceso, con vencido y antigüedad. Cuadra con "Cartera por
  cobrar" de Finanzas. Por cliente: WhatsApp con el resumen ya escrito (`receivableMessage`), copiar mensaje y el estado
  de cuenta público `/cuenta/<token>` (token kind "c" de `lib/shareLink.ts`, id = clinicId, 60 días, sin sesión, saldo del
  día en que se abre, con los datos de pago de `lib/paymentInfo.ts`). `/r/<token>` rechaza el kind "c".
- Pipeline comercial (`app/(lab)/pipeline/`, `lib/pipeline.ts`, `actions/pipeline.ts`, modelo `PipelineLead`; `canSeePipeline` =
  ADMIN y COMERCIAL, en middleware y menú): mismo formato que `Pipeline_Pets_and_Lab.xlsx` (G:\Shared drives\Pets Lab\Comercial,
  copia en `lib/templates/`): datos de la clínica / oportunidad / seguimiento / notas; etapas "1. Prospecto"…"8. Perdido" con su
  probabilidad, canales y orígenes en `lib/pipeline.ts`. Probabilidad, valor ponderado, días sin contacto y estado de seguimiento
  se calculan (`computed`, mismas reglas que el Excel). `ensureClientLeads` agrega sola cada clínica actual (sin Pets & Pets) con
  sus datos y la pasa a "7. Ganado" al enviar su primera muestra (salvo "8. Perdido"). Vista Resumen = hoja Resumen. "Descargar
  Excel" (`/pipeline/excel`) llena la plantilla (filas 5–504) conservando listas, colores y fórmulas (`outputFileTracingIncludes`
  en next.config.js). Los 30 prospectos del Excel se cargaron con `scripts/pipeline-inicial.ts` (8 se unieron a clientes).
- Dashboard financiero (`app/(lab)/finanzas/`, `lib/finance.ts`, CSV en `/finanzas/csv`): solo Michel y Guillermo
  (`lib/permissions.ts: FINANCE_EMAILS` + `canSeeFinance`, revisado en middleware, menú y página; Marcelo es ADMIN
  pero no lo ve). Venta = precio neto de Caja el día que se registra la muestra (Bogotá); recaudado = `amountPaid`
  (no hay fecha de pago); Pets & Pets (noCharge) no suma a ventas, va aparte; procesados = `completedAt`. Compara
  contra el período anterior de igual duración. Gráficos SVG propios (`finanzas/Charts.tsx`), una serie por gráfico.
- Inventario (`InventoryItem`, `RecipeItem`, `InventoryMovement`, rutas
  `app/(lab)/inventario/`): cada `ExamTemplate` puede tener una "receta" (`RecipeItem`) que
  define qué insumos y en qué cantidad consume. Al completarse un `OrderExam` (por
  cualquiera de las dos vías de arriba) se descuenta automáticamente el stock según la
  receta (`lib/inventory.ts: consumeInventoryForExam`, ejecutado dentro de la misma
  transacción que marca el examen como completado). Si se revierte un PDF subido (vuelve a
  PENDIENTE), el consumo se restaura (`restoreInventoryForExam`). `InventoryItem.unit` es
  texto libre (ML, GR, MG, unidades, etc.) para admitir cualquier presentación.

## Almacenamiento de archivos — usar SIEMPRE Vercel Blob, nunca fs local

Los PDFs subidos se guardan con `@vercel/blob` (`put`/`get`/`del`), store en modo
**privado** (contienen datos de pacientes/dueños). Ver `app/api/upload/[examId]/route.ts`
y `app/api/pdf/exam/[examId]/route.ts`. **Nunca** escribas a `fs`/`public/uploads` en una
ruta de API — el filesystem de Vercel es de solo lectura en producción y esas escrituras
fallan silenciosamente en el cliente (bug real que causó horas de "se queda subiendo").
Requiere la env var `BLOB_READ_WRITE_TOKEN` (se agrega sola al conectar un Blob store al
proyecto en Vercel).

## Región: funciones en São Paulo (`vercel.json`: `gru1`)

La base (Supabase) está en sa-east-1 (São Paulo). Las funciones corrían en iad1 (Washington) y cada consulta cruzaba el
continente: las páginas tardaban varios segundos. No quitar `"regions": ["gru1"]`.

## Base de datos — pooler en modo transacción, no sesión

`DATABASE_URL` debe apuntar al pooler de Supabase en **puerto 6543** con
`?pgbouncer=true&connection_limit=1`. El puerto 5432 (modo sesión, límite de 15
conexiones) se agota rápido con funciones serverless de Vercel y tira
`FATAL: max clients reached in session mode` — causó el error 500 del dashboard en
producción una vez. No lo cambies de vuelta a 5432.

## Comandos

```
npm run dev       # servidor de desarrollo
npm run build     # prisma generate && next build
npm run db:push   # aplicar schema.prisma a la BD (sin migraciones)
npm run db:seed   # sembrar catálogo de ejemplo — DESTRUCTIVO, ver arriba
npm run db:studio # Prisma Studio
```

### Gotcha de Windows: rutas con "&" rompen los shims .cmd de npm

Si el proyecto vive en una ruta con `&` (ej. `...\Pets & Lab\...`), los shims `.cmd` que
genera npm en `node_modules\.bin` (como `next.cmd`) truncan el path y fallan con
`Cannot find module '...\next\dist\bin\next'`. Si `npm run dev` falla así, usa `node`
directo contra el binario:

```
node "node_modules\next\dist\bin\next" dev
```

`npm install` normal sí funciona bien (el problema es solo con los shims ya generados).

### Gotcha de `db:push` colgado indefinidamente

`prisma db push` (y por lo tanto `npm run build` en frío tras cambiar el schema) se queda
colgado sin avanzar cuando `DATABASE_URL` apunta al pooler en modo transacción (puerto
6543): ese modo no soporta el advisory lock que Prisma usa para aplicar cambios de schema.
Solución: cambiar temporalmente el puerto de `DATABASE_URL` a **5432** (modo sesión, mismo
host y credenciales, sin `?pgbouncer=true&connection_limit=1`), correr `npx prisma db
push`, y devolver el `.env` a 6543 apenas termine. No lo dejes en 5432 — ver nota del
pooler arriba.

### Gotcha de OneDrive: error transitorio de webpack en globals.css

Si `next dev` tira `Error: UNKNOWN: unknown error, read ... globals.css` en la primera
compilación, es un problema intermitente de sincronización de OneDrive con el caché de
Next. Solución: borrar `.next` y reiniciar el servidor.

## Variables de entorno (`.env`, no versionado)

- `DATABASE_URL` — ver nota del pooler arriba.
- `NEXTAUTH_SECRET`, `NEXTAUTH_URL` — NextAuth.
- `BLOB_READ_WRITE_TOKEN` — Vercel Blob (se inyecta sola en producción; en local hace
  falta si vas a probar subida de PDFs).

## Deploy

Push a `main` → Vercel despliega solo (`petslab.com.co`). No hay ambiente de staging.

## Seguridad de la base (2026-11-03)
Todas las tablas de `public` tienen RLS activo **sin políticas**, y a `anon`/`authenticated` se les quitaron los
permisos (también los "default privileges" para tablas nuevas). Nada usa la API pública de Supabase: la app entra
con `DATABASE_URL` como `postgres`, que se salta el RLS. Si una migración crea una tabla nueva, activarle RLS
(`alter table "X" enable row level security`) o Supabase vuelve a mandar el aviso "Table publicly accessible".
