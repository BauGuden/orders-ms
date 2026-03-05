# Orders Microservice (`orders-ms`)

Microservicio de órdenes construido con **NestJS**, **Prisma ORM** (PostgreSQL) y comunicación por **NATS** como capa de transporte. Se comunica con `product-ms` para validar productos antes de crear órdenes. Forma parte de una arquitectura de microservicios junto con `product-ms` y `client-gateway`.

---

## Tabla de Contenidos

1. [Tecnologías y Librerías](#tecnologías-y-librerías)
2. [Variables de Entorno](#variables-de-entorno)
3. [Configuración de Prisma](#configuración-de-prisma)
4. [Docker (PostgreSQL)](#docker-postgresql)
5. [Estructura del Proyecto](#estructura-del-proyecto)
6. [Carpeta `src/config`](#carpeta-srcconfig)
7. [Carpeta `src/common`](#carpeta-srccommon)
8. [Carpeta `src/transports`](#carpeta-srctransports)
9. [Carpeta `src/orders`](#carpeta-srcorders)
10. [Punto de Entrada (`main.ts`)](#punto-de-entrada-maints)
11. [Dockerfile](#dockerfile)
12. [Instalación y Ejecución](#instalación-y-ejecución)
13. [Patrones de Mensajes (NATS)](#patrones-de-mensajes-nats)

---

## Tecnologías y Librerías

### Dependencias de Producción

| Paquete | Versión | Descripción |
|---------|---------|-------------|
| `@nestjs/common` | ^11.0.1 | Módulo común de NestJS (decoradores, pipes, guards, filtros, etc.) |
| `@nestjs/core` | ^11.0.1 | Núcleo del framework NestJS |
| `@nestjs/mapped-types` | * | Utilidades para crear DTOs derivados (`PartialType`, `OmitType`, etc.) |
| `@nestjs/microservices` | ^11.1.14 | Soporte de microservicios en NestJS (transporte NATS, TCP, etc.) |
| `@nestjs/platform-express` | ^11.0.1 | Adaptador HTTP Express para NestJS |
| `@prisma/adapter-pg` | ^7.4.1 | Adaptador de Prisma para conectar con PostgreSQL mediante `pg` |
| `@prisma/client` | ^7.4.1 | Cliente auto-generado de Prisma para interactuar con la base de datos |
| `class-transformer` | ^0.5.1 | Transformación de objetos planos a instancias de clases (usado con `@Type()`, `@ValidateNested()`) |
| `class-validator` | ^0.14.3 | Validación de DTOs mediante decoradores (`@IsArray()`, `@IsEnum()`, `@IsUUID()`, etc.) |
| `dotenv` | ^17.3.1 | Carga variables de entorno desde `.env` a `process.env` |
| `joi` | ^18.0.2 | Validación de esquemas para las variables de entorno al arrancar |
| `nats` | ^2.29.3 | Cliente NATS para la comunicación entre microservicios |
| `pg` | ^8.18.0 | Driver nativo de PostgreSQL para Node.js (usado por `@prisma/adapter-pg`) |
| `reflect-metadata` | ^0.2.2 | Polyfill de metadata requerido por NestJS y class-transformer |
| `rxjs` | ^7.8.1 | Programación reactiva, usada internamente por NestJS y para `firstValueFrom()` |

### Dependencias de Desarrollo

| Paquete | Descripción |
|---------|-------------|
| `prisma` (^7.4.1) | CLI de Prisma para migraciones y generación del cliente |
| `typescript` (^5.7.3) | Compilador TypeScript |
| `@nestjs/cli` | CLI de NestJS para generar recursos y compilar |
| `jest` / `ts-jest` | Framework de testing |
| `eslint` / `prettier` | Linting y formateo de código |
| `ts-node` | Ejecución directa de TypeScript en Node.js |

---

## Variables de Entorno

El microservicio requiere un archivo `.env` en la raíz del proyecto:

```env
# Puerto del microservicio (requerido)
PORT=3002

# URL de conexión a PostgreSQL (requerido)
DATABASE_URL="postgresql://postgres:123456@localhost:5432/ordersdb?schema=public"

# Servidores NATS separados por coma (requerido)
NATS_SERVERS="nats://localhost:4222,nats://localhost:4223"

# --- Variables comentadas (migración de TCP a NATS) ---
# Antes se usaba conexión directa TCP con product-ms:
# PRODUCTS_MICROSERVICE_HOST=localhost
# PRODUCTS_MICROSERVICE_PORT=3001
# Estas variables fueron reemplazadas por NATS_SERVERS al migrar
# la comunicación entre microservicios de TCP a NATS.
```

### Validación de Variables

Las variables se validan al iniciar la aplicación usando **Joi** en `src/config/envs.ts`:

```typescript
const envsSchema = joi.object({
    PORT: joi.number().required(),
    DATABASE_URL: joi.string().required(),
    // PRODUCTS_MICROSERVICE_HOST: joi.string().required(),   ← comentado (migración a NATS)
    // PRODUCTS_MICROSERVICE_PORT: joi.number().required(),   ← comentado (migración a NATS)
    NATS_SERVERS: joi.array().items(joi.string()).required(),
}).unknown();
```

- `NATS_SERVERS` se parsea desde un string separado por comas a un `string[]` antes de validar.
- Las validaciones de `PRODUCTS_MICROSERVICE_HOST` y `PRODUCTS_MICROSERVICE_PORT` están comentadas porque la comunicación migró de TCP directo a NATS.
- Si alguna variable requerida falta o es inválida, el microservicio lanza un error y no arranca.

---

## Configuración de Prisma

### Archivo `prisma/schema.prisma`

```prisma
generator client {
  provider     = "prisma-client"
  output       = "../generated/prisma"
  moduleFormat = "cjs"
}

datasource db {
  provider = "postgresql"
}

enum OrderStatus {
  PENDING
  DELIVERED
  CANCELLED
}

model Order {
  id          String      @id @default(uuid())
  totalAmount Float
  totalItems  Int
  status      OrderStatus @default(PENDING)
  paid        Boolean     @default(false)
  paidAt      DateTime?
  createdAt   DateTime    @default(now())
  updatedAt   DateTime    @updatedAt
  OrderItem   OrderItem[]
}

model OrderItem {
  id        String  @id @default(uuid())
  productId Int
  quantity  Int
  price     Float
  Order     Order?  @relation(fields: [orderId], references: [id])
  orderId   String?
}
```

**Puntos clave:**

- **Base de datos**: PostgreSQL (levantada con Docker Compose).
- **IDs**: UUIDs generados automáticamente (`@default(uuid())`).
- **Enum `OrderStatus`**: `PENDING`, `DELIVERED`, `CANCELLED` — definido a nivel de base de datos.
- **Modelo `Order`**: Contiene `totalAmount`, `totalItems`, `status`, `paid`, `paidAt` y timestamps.
- **Modelo `OrderItem`**: Relación uno-a-muchos con `Order`. Almacena `productId`, `quantity` y `price` (el precio se obtiene de `product-ms` al crear la orden).
- **Output**: El cliente generado se ubica en `generated/prisma/`.

### Archivo `prisma.config.ts`

```typescript
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env["DATABASE_URL"] },
});
```

Configura Prisma para usar `dotenv` y la variable `DATABASE_URL` del `.env` para las migraciones.

### Conexión a la Base de Datos (en `OrdersService`)

A diferencia de `product-ms` que tiene un `PrismaService` separado, en `orders-ms` el servicio **extiende directamente `PrismaClient`**:

```typescript
@Injectable()
export class OrdersService extends PrismaClient implements OnModuleInit {
  constructor(@Inject(NATS_SERVICES) private readonly productsClient: ClientProxy) {
    const adapter = new PrismaPg({ connectionString: envs.databaseUrl });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('OrdersService initialized and connected to the database');
  }
}
```

- Usa `@prisma/adapter-pg` con `PrismaPg` para conectar a PostgreSQL.
- La conexión se establece en `onModuleInit()` al inicializar el módulo.
- También recibe por inyección el `ClientProxy` de NATS para comunicarse con `product-ms`.

### Migraciones

Las migraciones se encuentran en `prisma/migrations/`:

- `20260224195009_init` — Creación inicial de la tabla `Order`.
- `20260226183117_order_item` — Creación de la tabla `OrderItem` y relación con `Order`.

---

## Docker (PostgreSQL)

### `docker-compose.yml`

```yaml
services:
  orders-db:
    image: postgres:17
    restart: always
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: 123456
      POSTGRES_DB: ordersdb
    ports:
      - '5432:5432'
    volumes:
      - orders-db-data:/var/lib/postgresql/data

volumes:
  orders-db-data:
```

Levanta una instancia de **PostgreSQL 17** con:

- **Usuario**: `postgres`
- **Contraseña**: `123456`
- **Base de datos**: `ordersdb`
- **Puerto**: `5432`
- **Volumen persistente**: `orders-db-data` para no perder datos al reiniciar.

```bash
# Levantar la base de datos
docker compose up -d
```

---

## Estructura del Proyecto

```
orders-ms/
├── .env                            # Variables de entorno
├── dockerfile                      # Imagen Docker del microservicio
├── docker-compose.yml              # PostgreSQL con Docker
├── package.json                    # Dependencias y scripts
├── prisma.config.ts                # Configuración de Prisma (datasource, migraciones)
├── prisma/
│   ├── schema.prisma               # Esquema de la base de datos (Order, OrderItem, OrderStatus)
│   └── migrations/                 # Migraciones de Prisma
│       ├── 20260224195009_init/
│       └── 20260226183117_order_item/
├── generated/
│   └── prisma/                     # Cliente Prisma auto-generado
│       ├── client.ts
│       ├── enums.ts                # Enum OrderStatus exportado
│       └── models.ts
└── src/
    ├── main.ts                     # Punto de entrada del microservicio
    ├── app.module.ts               # Módulo raíz (importa OrdersModule y NatsModule)
    ├── config/
    │   ├── envs.ts                 # Validación y exportación de variables de entorno
    │   ├── services.ts             # Constantes de nombres de servicios (NATS_SERVICES)
    │   └── index.ts                # Barrel file
    ├── common/
    │   ├── dto/
    │   │   └── pagination.dto.ts   # DTO reutilizable de paginación
    │   ├── exceptions/
    │   │   └── rpc-custom-exception.filter.ts  # Filtro de excepciones RPC
    │   └── index.ts                # Barrel file
    ├── transports/
    │   └── nats.module.ts          # Módulo de transporte NATS (ClientProxy)
    └── orders/
        ├── orders.module.ts        # Módulo de órdenes
        ├── orders.controller.ts    # Controlador con @MessagePattern
        ├── orders.service.ts       # Lógica de negocio (extiende PrismaClient)
        ├── dto/
        │   ├── create-order.dto.ts         # DTO para crear orden
        │   ├── update-order.dto.ts         # DTO para actualizar orden (PartialType)
        │   ├── order-item.dto.ts           # DTO para items de la orden
        │   ├── order-pagination.dto.ts     # DTO de paginación con filtro por status
        │   ├── change-order-status.dto.ts  # DTO para cambiar estado de orden
        │   └── index.ts                    # Barrel file de DTOs
        └── enum/
            └── order.enum.ts       # Lista de estados válidos (OrderStatusList)
```

---

## Carpeta `src/config`

### `envs.ts`

Responsable de cargar y validar las variables de entorno:

```typescript
import 'dotenv/config';
import * as joi from 'joi';

interface EnvVars {
    PORT: number;
    DATABASE_URL: string;
    // PRODUCTS_MICROSERVICE_HOST: string;   ← comentado (migración TCP → NATS)
    // PRODUCTS_MICROSERVICE_PORT: number;   ← comentado (migración TCP → NATS)
    NATS_SERVERS: string[];
}
```

- La interfaz `EnvVars` incluye comentadas las propiedades `PRODUCTS_MICROSERVICE_HOST` y `PRODUCTS_MICROSERVICE_PORT`, que se usaban cuando la comunicación con `product-ms` era por TCP.
- Exporta el objeto `envs` con: `port`, `databaseUrl`, `natsServers`.
- Las propiedades comentadas `productsMicroserviceHost` y `productsMicroservicePort` también se dejaron como referencia de la migración.

### `services.ts`

Define las constantes de tokens de inyección para los servicios:

```typescript
// export const PRODUCT_SERVICE = 'PRODUCT_SERVICE';   ← comentado (era para TCP)
export const NATS_SERVICES = 'NATS_SERVICES';
```

- `PRODUCT_SERVICE` está comentado — se usaba como token cuando la comunicación con `product-ms` era vía TCP directo con `ClientsModule.register()` apuntando a host/puerto.
- `NATS_SERVICES` es el token activo, usado para inyectar el `ClientProxy` de NATS.

### `index.ts`

Barrel file que re-exporta todo desde `./envs` y `./services`.

---

## Carpeta `src/common`

### `dto/pagination.dto.ts`

DTO reutilizable para paginación:

```typescript
export class PaginationDto {
    @IsPositive()
    @IsOptional()
    @Type(() => Number)
    page: number = 1;

    @IsPositive()
    @IsOptional()
    @Type(() => Number)
    limit: number = 10;
}
```

- `page` (por defecto `1`): Número de página.
- `limit` (por defecto `10`): Registros por página.
- Usa `class-validator` y `class-transformer` para validación y transformación automática.

### `exceptions/rpc-custom-exception.filter.ts`

Filtro personalizado de excepciones RPC para convertir `RpcException` en respuestas HTTP legibles:

```typescript
@Catch(RpcException)
export class RpcCustomExceptionFilter implements ExceptionFilter {
  catch(exception: RpcException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const rpcError = exception.getError();

    if (
      typeof rpcError === 'object' &&
      rpcError !== null &&
      'status' in rpcError &&
      'message' in rpcError
    ) {
      const status = isNaN(+(rpcError.status as any)) ? 400 : +(rpcError.status as any);
      return response.status(status).json(rpcError);
    }

    response.status(400).json({
      statusCode: 400,
      message: rpcError,
    });
  }
}
```

**Comportamiento:**

1. Captura cualquier `RpcException` lanzada en el microservicio.
2. Si el error contiene propiedades `status` y `message` (formato estructurado), responde con ese status HTTP y el objeto de error.
3. Si el error es un string u otro formato, responde con status `400` y el mensaje.
4. Convierte `status` a número, y si no es numérico usa `400` como fallback.

### `index.ts`

Barrel file que exporta `PaginationDto` y `RpcCustomExceptionFilter`.

---

## Carpeta `src/transports`

### `nats.module.ts`

Módulo reutilizable que configura la conexión NATS como **cliente** (`ClientProxy`) para enviar mensajes a otros microservicios:

```typescript
@Module({
    imports: [
        ClientsModule.register([{
            name: NATS_SERVICES,
            transport: Transport.NATS,
            options: {
                servers: envs.natsServers,
            },
        }])
    ],
    exports: [
        ClientsModule.register([{
            name: NATS_SERVICES,
            transport: Transport.NATS,
            options: {
                servers: envs.natsServers,
            },
        }])
    ]
})
export class NatsModule {}
```

- Registra un `ClientProxy` con el token `NATS_SERVICES` usando `ClientsModule.register()`.
- Exporta el módulo para que otros módulos (como `OrdersModule`) puedan inyectar el `ClientProxy` con `@Inject(NATS_SERVICES)`.
- Se conecta a los servidores NATS configurados en las variables de entorno.
- Este módulo es importado tanto en `AppModule` como en `OrdersModule`.

---

## Carpeta `src/orders`

### `orders.module.ts`

```typescript
@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
  imports: [NatsModule]
})
export class OrdersModule {}
```

Importa `NatsModule` para que `OrdersService` pueda comunicarse con `product-ms` vía NATS.

### `orders.controller.ts`

Controlador que expone las operaciones mediante **`@MessagePattern`** de NATS (patrón string, no objeto):

| Patrón de Mensaje | Método | Descripción |
|-------------------|--------|-------------|
| `'createOrder'` | `create()` | Crea una nueva orden con sus items |
| `'findAllOrders'` | `findAll()` | Lista órdenes con paginación y filtro por status |
| `'findOneOrder'` | `findOne()` | Busca una orden por UUID |
| `'changeOrderStatus'` | `changeOrderStatus()` | Cambia el estado de una orden |

- Usa `@Payload()` para extraer datos del mensaje NATS.
- `findOne()` usa `ParseUUIDPipe` para validar que el ID sea un UUID válido.

### `orders.service.ts`

Servicio principal que **extiende `PrismaClient`** directamente e implementa `OnModuleInit`:

#### Constructor e Inyección

```typescript
constructor(
    @Inject(NATS_SERVICES) private readonly productsClient: ClientProxy
) {
    const adapter = new PrismaPg({ connectionString: envs.databaseUrl });
    super({ adapter });
}
```

- Inyecta `ClientProxy` con el token `NATS_SERVICES` para comunicarse con `product-ms`.
- Usa `PrismaPg` (adaptador PostgreSQL) con el connection string del `.env`.

#### `create(createOrderDto)` — Crear Orden

Flujo en 3 pasos:

1. **Validar productos**: Envía los `productId` a `product-ms` vía NATS (`{ cmd: 'validate_products' }`) usando `firstValueFrom()` de RxJS para convertir el Observable a Promise.
2. **Calcular valores**: Calcula `totalAmount` (suma de precio × cantidad) y `totalItems` (suma de cantidades) a partir de los productos validados.
3. **Crear en BD**: Usa `this.order.create()` con `createMany` en `OrderItem` para insertar la orden y todos sus items en una sola operación. Incluye los items en la respuesta y les agrega el `name` del producto obtenido de `product-ms`.

Si la validación falla, lanza `RpcException` con status `BAD_REQUEST`.

#### `findAll(orderPaginationDto)` — Listar Órdenes

- Paginación con `skip` y `take`.
- Filtro opcional por `status` (PENDING, DELIVERED, CANCELLED).
- Retorna `data` + `metadata` (total, page, lastPage).

#### `findOne(id)` — Buscar Orden por ID

- Busca la orden por UUID.
- Si no existe, lanza `RpcException` con status `NOT_FOUND`.
- Obtiene los `OrderItem` asociados y **valida los productos en `product-ms`** vía NATS para incluir el `name` de cada producto en la respuesta.

#### `changeOrderStatus(changeOrderStatusDto)` — Cambiar Estado

- Verifica que la orden exista con `findOne()`.
- Si el status actual es igual al solicitado, retorna la orden sin cambios.
- Actualiza el status con `this.order.update()`.

### DTOs

#### `create-order.dto.ts`

```typescript
export class CreateOrderDto {
    @IsArray()
    @ArrayMinSize(1)
    @ValidateNested({ each: true })
    @Type(() => OrderItemDto)
    items: OrderItemDto[];

    // @IsNumber()
    // @IsPositive()
    // totalAmount: number;           ← comentado: se calcula automáticamente

    // @IsNumber()
    // @IsPositive()
    // totalItems: number;            ← comentado: se calcula automáticamente

    // @IsEnum(OrderStatusList, ...)
    // @IsOptional()
    // status: OrderStatus = OrderStatus.PENDING;  ← comentado: se usa el default de Prisma

    // @IsBoolean()
    // @IsOptional()
    // paid: boolean = false;         ← comentado: se usa el default de Prisma
}
```

**Código comentado explicado:**

- `totalAmount` y `totalItems` se comentaron porque **se calculan automáticamente** en el servicio a partir de los productos validados y sus cantidades.
- `status` y `paid` se comentaron porque **usan los valores por defecto del modelo Prisma** (`PENDING` y `false` respectivamente).
- Solo queda `items` como propiedad requerida: un array de `OrderItemDto` con al menos 1 elemento.

#### `order-item.dto.ts`

```typescript
export class OrderItemDto {
    @IsNumber()
    @IsPositive()
    productId: number;

    @IsNumber()
    @IsPositive()
    quantity: number;

    @IsNumber()
    @IsPositive()
    price: number;
}
```

Cada item de la orden requiere: `productId`, `quantity` y `price` (todos numéricos y positivos).

#### `update-order.dto.ts`

```typescript
export class UpdateOrderDto extends PartialType(CreateOrderDto) {
  id: number;
}
```

Extiende `CreateOrderDto` con `PartialType` (todos los campos opcionales) y agrega `id` obligatorio.

#### `order-pagination.dto.ts`

```typescript
export class OrderPaginationDto extends PaginationDto {
    @IsOptional()
    @IsEnum(OrderStatus, {
        message: `Status must be one of the following values: ${Object.values(OrderStatus).join(', ')}`
    })
    status: OrderStatus;
}
```

Extiende `PaginationDto` (page, limit) agregando un filtro opcional por `status` que se valida contra el enum `OrderStatus` de Prisma.

#### `change-order-status.dto.ts`

```typescript
export class ChangeOrderStatusDto {
    @IsUUID(4)
    id: string;

    @IsEnum(OrderStatusList, {
        message: `Status must be one of the following: ${Object.values(OrderStatusList).join(', ')}`
    })
    status: OrderStatus;
}
```

- `id`: UUID v4 obligatorio.
- `status`: Validado contra `OrderStatusList` (array con PENDING, DELIVERED, CANCELLED).
- Usa el tipo `OrderStatus` importado desde `generated/prisma/browser`.

#### `index.ts` (barrel)

Exporta todos los DTOs: `CreateOrderDto`, `UpdateOrderDto`, `OrderPaginationDto`, `ChangeOrderStatusDto`, `OrderItemDto`.

### `enum/order.enum.ts`

```typescript
import { OrderStatus } from "generated/prisma/enums";

export const OrderStatusList = [
    OrderStatus.PENDING,
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED
]
```

Array constante con los estados válidos, usado para validación con `@IsEnum()` en los DTOs. Importa el enum directamente del cliente Prisma generado.

---

## Punto de Entrada (`main.ts`)

```typescript
const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.NATS,
    options: {
        servers: envs.natsServers,
    },
});

app.useGlobalPipes(
    new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
    }),
);

await app.listen();
```

- Se crea como **microservicio** (no como app HTTP) con transporte **NATS**.
- `ValidationPipe` global:
  - `whitelist: true` — Remueve propiedades no definidas en el DTO.
  - `forbidNonWhitelisted: true` — Lanza error si se envían propiedades no permitidas.
  - **Nota**: A diferencia de `product-ms`, aquí no se usa `transform: true`.

---

## Dockerfile

```dockerfile
FROM node:22-alpine3.19
WORKDIR /usr/src/app
COPY package.json ./
COPY package-lock.json ./
RUN npm install
COPY . .
EXPOSE 3002
```

Imagen basada en **Node.js 22 Alpine**. Expone el puerto `3002`.

---

## Instalación y Ejecución

```bash
# 1. Levantar PostgreSQL con Docker
docker compose up -d

# 2. Instalar dependencias
npm install

# 3. Configurar variables de entorno
cp .env.example .env   # (o crear el .env manualmente)

# 4. Ejecutar migraciones y generar cliente Prisma
npx prisma migrate dev
npx prisma generate

# 5. Iniciar en modo desarrollo (ejecuta migraciones + watch mode)
npm run start:dev

# 6. Iniciar en producción
npm run build
npm run start:prod
```

### Scripts Disponibles

| Script | Comando | Descripción |
|--------|---------|-------------|
| `start` | `nest start` | Inicia el microservicio |
| `start:dev` | `prisma migrate dev && prisma generate && nest start --watch` | Migra BD + genera cliente + modo watch |
| `start:prod` | `node dist/main` | Ejecuta la versión compilada |
| `build` | `nest build` | Compila el proyecto |
| `docker:start` | `prisma migrate dev && prisma generate` | Prepara la BD (usado internamente por `start:dev`) |

---

## Patrones de Mensajes (NATS)

### Mensajes que **escucha** este microservicio:

```
'createOrder'          → Payload: { items: [{ productId: number, quantity: number, price: number }] }
'findAllOrders'        → Payload: { page?: number, limit?: number, status?: 'PENDING' | 'DELIVERED' | 'CANCELLED' }
'findOneOrder'         → Payload: { id: string (UUID) }
'changeOrderStatus'    → Payload: { id: string (UUID), status: 'PENDING' | 'DELIVERED' | 'CANCELLED' }
```

### Mensajes que **envía** a `product-ms`:

```
{ cmd: 'validate_products' }  → Payload: number[] (array de productIds)
```

Este mensaje se envía en `create()` y `findOne()` para validar que los productos existan y obtener sus datos (nombre, precio).

---

## Comunicación entre Microservicios

```
┌─────────────────┐       NATS        ┌─────────────────┐
│  client-gateway │  ──────────────►  │    orders-ms     │
│                 │  'createOrder'    │                  │
│                 │  'findAllOrders'  │  (PostgreSQL)    │
│                 │  'findOneOrder'   │                  │
│                 │  'changeOrder...' │                  │
└─────────────────┘                   └──────┬───────────┘
                                             │
                                             │ { cmd: 'validate_products' }
                                             │ (via NATS)
                                             ▼
                                      ┌─────────────────┐
                                      │   product-ms     │
                                      │   (SQLite)       │
                                      └─────────────────┘
```

El `client-gateway` envía mensajes a `orders-ms`, que a su vez se comunica con `product-ms` para validar productos antes de crear o consultar órdenes.