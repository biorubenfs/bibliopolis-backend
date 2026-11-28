# Bibliopolis API

API REST de Bibliopolis para gestionar usuarios, sus bibliotecas personales y los libros que contienen. Los metadatos de los libros se obtienen por ISBN de fuentes externas (Google Books y Open Library).

## Recursos

| Recurso                          | Ruta base     | Descripción                                                              |
| -------------------------------- | ------------- | ------------------------------------------------------------------------ |
| [Auth](api/auth.md)              | `/auth`       | Login y datos del usuario autenticado                                    |
| [Users](api/users.md)            | `/users`      | Gestión de usuarios y del perfil propio                                  |
| [Books](api/books.md)            | `/books`      | Catálogo compartido de libros, indexado por ISBN                         |
| [Libraries](api/libraries.md)    | `/libraries`  | Bibliotecas del usuario y libros que contienen                           |
| [Shared Libraries](api/shared-libraries.md) | `/shared-libraries` | Bibliotecas que otros usuarios han compartido con el usuario, en solo lectura |
| [User Books](api/user-books.md)  | `/user-books` | Ejemplares de libros de un usuario (valoración, notas, exportación)      |
| [External](api/external.md)      | `/external`   | Búsqueda de un libro por ISBN en el catálogo y en las fuentes externas   |
| [Imports](api/imports.md)        | `/imports`    | Importación de libros a una biblioteca desde un fichero CSV              |
| [Tags](api/tags.md)              | `/tags`       | Etiquetas para clasificar y filtrar las bibliotecas                      |
| [Notifications](api/notifications.md) | `/notifications` | Notificaciones del usuario dentro de la aplicación              |
| [Notification Templates](api/notification-templates.md) | `/notification-templates` | Textos de las notificaciones, editables por los administradores |
| [Task Runs](api/task-runs.md) | `/task-runs` | Historial de las tareas programadas (sincronización de libros con las fuentes), para los administradores |

Además, `GET /` es un endpoint público de estado:

```json
{
  "success": true,
  "time": "2026-11-02T10:00:00.000Z",
  "version": "1.0.0"
}
```

## Autenticación

Todas las rutas salvo `/auth/login` y `GET /` requieren un token JWT. El token se obtiene con [`POST /auth/login`](api/auth.md#post-authlogin) y se envía en la cabecera `Authorization`:

```
Authorization: Bearer <accessToken>
```

- Solo hay un token (no hay refresh token). Su caducidad es configurable en el servidor (7 días por defecto).
- No hay logout en el servidor: el cliente descarta el token, que sigue siendo válido hasta que caduca.
- El token contiene el ID del usuario y su rol (`regular` o `admin`). Algunos endpoints solo están disponibles para administradores.
- Un administrador gestiona el catálogo y los usuarios; no tiene bibliotecas. Las rutas `/libraries`, `/shared-libraries`, `/user-books`, `/imports` y `/tags` responden `403` a un administrador.

Errores de autenticación (`401 Unauthorized`):

| `errorCode`                | `message`             | Causa                                                  |
| -------------------------- | --------------------- | ------------------------------------------------------ |
| `TOKEN NOT PROVIDED ERROR` | `token not provided`  | No se ha enviado la cabecera `Authorization`           |
| `INVALID TOKEN ERROR`      | `invalid token`       | Token mal formado o firma no válida                    |
| `INVALID TOKEN ERROR`      | `token expired`       | El token ha caducado                                   |

Errores de permisos por rol (`403 Forbidden`):

| `errorCode`        | `message`                | Causa                                                                  |
| ------------------ | ------------------------ | ---------------------------------------------------------------------- |
| `PERMISSION ERROR` | `must be admin`          | El endpoint requiere rol `admin`                                       |
| `PERMISSION ERROR` | `must be a regular user` | El endpoint es solo para usuarios normales (`/libraries`, `/shared-libraries`, `/user-books`, `/imports`, `/tags`, `/notifications`) |

## Formato de las respuestas

Recurso único:

```json
{
  "results": {
    "type": "libraries",
    "id": "01J9W8VR2CFZW8PJ1Q8Y4Y5WEX",
    "attributes": { }
  }
}
```

Algunas respuestas añaden junto a `results` un objeto `meta` con datos que no son atributos del recurso, como la contraseña generada en [`POST /users`](api/users.md#post-users).

Colección (con información de paginación):

```json
{
  "results": [ ],
  "paginationInfo": {
    "skip": 0,
    "limit": 10,
    "total": 100
  }
}
```

Los identificadores son [ULIDs](https://github.com/ulid/spec) y las fechas se devuelven en formato ISO 8601.

## Validación del body

El body de las peticiones se valida antes de procesarlas. Los campos que no estén documentados para un endpoint se ignoran y no se guardan, y a los campos opcionales que se omitan se les aplica su valor por defecto.

## ISBN

Todos los endpoints que reciben un ISBN aplican las mismas reglas:

- Se eliminan los guiones y los espacios.
- Un ISBN-10 es válido si su dígito de control es correcto.
- Un ISBN-13 es válido si su dígito de control es correcto y empieza por `978` o `979`. Los códigos de barras EAN-13 con otro prefijo no son libros y se rechazan, igual que los que empiezan por `979-0`, que es el prefijo de las partituras ([ISMN](https://www.loc.gov/ismn/structure.html)).

Todo libro tiene ISBN-13, pero no todos tienen ISBN-10: solo los ISBN-13 con prefijo `978` tienen un ISBN-10 equivalente. Los de prefijo `979` se asignaron directamente como ISBN-13, así que su `isbn10` es `null`.

## Paginación

Los endpoints que devuelven colecciones aceptan los query params:

| Param   | Tipo   | Por defecto | Descripción                               |
| ------- | ------ | ----------- | ----------------------------------------- |
| `skip`  | number | `0`         | Elementos a omitir (`>= 0`)               |
| `limit` | number | `10`        | Número máximo de resultados (`1` – `100`) |

Valores fuera de rango devuelven un `400` con `errorCode` `VALIDATION ERROR`.

## Errores

Todos los errores tienen el mismo formato:

```json
{
  "statusCode": 400,
  "errorCode": "VALIDATION ERROR",
  "message": "invalid body",
  "validationError": [
    {
      "code": "invalid_type",
      "expected": "string",
      "received": "undefined",
      "path": ["name"],
      "message": "Required"
    }
  ]
}
```

`validationError` solo aparece en los errores de validación y contiene los detalles devueltos por [zod](https://zod.dev).

| Status | `errorCode`                 | Descripción                                                       |
| ------ | --------------------------- | ----------------------------------------------------------------- |
| 400    | `VALIDATION ERROR`          | Body o query params no válidos                                    |
| 400    | `INVALID PASSWORD`          | La contraseña actual no es correcta (cambio de contraseña)        |
| 400    | `INVALID IMPORT FILE`       | Falta el fichero de una importación, o no se puede leer           |
| 400    | `IMPORT TOO MANY ROWS`      | El fichero de una importación supera el límite de filas           |
| 400    | `IMPORT WITHOUT ISBN COLUMN` | El fichero de una importación no tiene columna de ISBN           |
| 400    | `IMPORT WITHOUT VALID ISBN` | El fichero de una importación no tiene ninguna fila válida        |
| 400    | `INVALID TEMPLATE VARIABLE` | Una plantilla de notificación usa una variable que su tipo no ofrece, o llaves mal cerradas |
| 401    | `TOKEN NOT PROVIDED ERROR`  | Falta el token                                                    |
| 401    | `INVALID TOKEN ERROR`       | Token no válido o caducado                                        |
| 403    | `INVALID CREDENTIALS ERROR` | Email o contraseña incorrectos en el login                        |
| 403    | `PERMISSION ERROR`          | El usuario no tiene permisos sobre el recurso, o su rol no le da acceso al endpoint |
| 404    | `NOT FOUND ERROR`           | El recurso no existe                                              |
| 404    | `BOOKS API ERROR`           | El libro no se ha encontrado en ninguna fuente externa            |
| 409    | `CONFLICT ERROR`            | El recurso ya existe (email, ISBN, nombre de biblioteca o de etiqueta, …) |
| 409    | `IMPORT ALREADY ACTIVE`     | El usuario ya tiene una importación en curso                      |
| 409    | `TAG LIMIT REACHED`         | El usuario ya tiene el máximo de etiquetas personales             |
| 409    | `LIBRARY MEMBERS LIMIT REACHED` | La biblioteca ya tiene el máximo de miembros                  |
| 409    | `TASK ALREADY RUNNING`      | La tarea programada ya tiene una ejecución en curso               |
| 422    | `COVER NOT AVAILABLE`       | La fuente elegida no tiene portada para el libro                  |
| 413    | `IMPORT FILE TOO LARGE`     | El fichero de una importación supera el límite de tamaño          |
| 429    | `TOO MANY REQUESTS ERROR`   | Demasiados intentos de login fallidos, o demasiadas invitaciones fallidas a bibliotecas |
| 500    | `INTERNAL SERVER ERROR`     | Error inesperado del servidor                                     |
| 503    | `SOURCES UNAVAILABLE ERROR` | Libro no encontrado y al menos una fuente externa ha fallado      |
