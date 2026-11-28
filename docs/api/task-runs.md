# API de Ejecuciones de tareas

Este documento describe los endpoints con los que los administradores consultan el historial de las tareas programadas y las lanzan a mano.

Todos los endpoints son **solo para administradores**: un usuario `regular` recibe un `403` (`must be admin`).

Por ahora hay una única tarea:

| `taskName`                | Cuándo se ejecuta     | Qué hace |
| ------------------------- | --------------------- | -------- |
| `sync-books-from-sources` | Los sábados a las 3:00 | Busca en las fuentes externas los libros del catálogo sin autores o sin portada y rellena solo lo que les falta. Los cambios se propagan a los user-books del libro |

Cada ejecución (*run*) guarda un elemento (*item*) por cada libro que ha procesado. Las ejecuciones y sus elementos se borran automáticamente a los **180 días**.

Solo puede haber una ejecución en curso de cada tarea. Si el servidor se para durante una ejecución, al volver a arrancar esa ejecución pasa a `interrupted`.

Atributos de una ejecución:

| Campo        | Tipo           | Descripción |
| ------------ | -------------- | ----------- |
| `taskName`   | string         | Tarea ejecutada (ver tabla anterior) |
| `trigger`    | string         | Quién la lanzó: `cron` (la programación) o `manual` (un administrador, con [`POST /task-runs`](#post-task-runs)) |
| `status`     | string         | `running`, `completed`, `failed` (la tarea se detuvo por un error) o `interrupted` (el servidor se paró durante la ejecución) |
| `counts`     | object         | Recuento de los elementos, calculado en cada lectura: también es correcto mientras la ejecución sigue en curso (ver [Recuentos](#recuentos)) |
| `startedAt`  | date           | Inicio de la ejecución |
| `finishedAt` | date \| null   | Fin de la ejecución, o `null` si sigue en curso |
| `error`      | string \| null | Mensaje del error que detuvo la tarea, solo con `status` `failed` |

## Recuentos

| Campo               | Tipo   | Descripción |
| ------------------- | ------ | ----------- |
| `total`             | number | Libros procesados |
| `updated`           | number | Libros a los que se les ha rellenado algún dato |
| `skipped`           | number | Libros que no se han podido completar (ver [Motivos](#motivos)) |
| `failed`            | number | Libros en los que se produjo un error inesperado |
| `userBooksModified` | number | User-books actualizados al propagar los cambios |

Atributos de un elemento:

| Campo               | Tipo           | Descripción |
| ------------------- | -------------- | ----------- |
| `runId`             | string         | ID de la ejecución |
| `bookId`            | string         | ID del libro del catálogo |
| `isbn`              | string \| null | ISBN con el que se consultaron las fuentes (el ISBN-13, o el ISBN-10 si no hay), o `null` si el libro no tiene |
| `bookTitle`         | string         | Título del libro en el momento de la ejecución |
| `outcome`           | string         | `updated`, `skipped` o `failed` |
| `reason`            | string \| null | Por qué no se actualizó (ver [Motivos](#motivos)), o `null` si `outcome` es `updated` |
| `changes`           | object         | Lo que se ha rellenado: `authors` (string[] \| null) y `cover` (`{ source, value, coverUrl }` \| null, con la URL de la portada como en [Books](books.md)). Un campo es `null` si no se cambió |
| `userBooksModified` | number         | User-books actualizados al propagar los cambios de este libro |
| `errorMessage`      | string \| null | Mensaje del error, solo con `outcome` `failed` |
| `createdAt`         | date           | Momento en que se procesó el libro |

## Motivos

| `reason`               | `outcome` | Descripción |
| ---------------------- | --------- | ----------- |
| `no_isbn`              | `skipped` | El libro no tiene ISBN con el que consultar las fuentes |
| `no_useful_data`       | `skipped` | Las fuentes conocen el libro, pero no aportan lo que le falta |
| `not_found_in_sources` | `skipped` | Ninguna fuente conoce el ISBN |
| `error`                | `failed`  | Error inesperado al procesar el libro (ver `errorMessage`) |

Un libro que se salta seguirá incompleto y volverá a procesarse en la siguiente ejecución, así que puede aparecer en varias. Se puede completar a mano desde el catálogo ([`PATCH /books/:id`](books.md#patch-booksid)).

---

## GET /task-runs

Lista las ejecuciones, de la más reciente a la más antigua.

### Query params

Admite [paginación](../index.md#paginacion) y estos filtros:

| Param      | Tipo   | Requerido | Descripción |
| ---------- | ------ | --------- | ----------- |
| `taskName` | string | No        | Solo las ejecuciones de esa tarea |

### Respuestas

#### 200 OK

```json
{
  "results": [
    {
      "type": "task-runs",
      "id": "01JDQ7T3K8P5W2M9X4C6V1B0NZ",
      "attributes": {
        "taskName": "sync-books-from-sources",
        "trigger": "cron",
        "status": "completed",
        "counts": {
          "total": 4,
          "updated": 2,
          "skipped": 1,
          "failed": 1,
          "userBooksModified": 3
        },
        "startedAt": "2026-11-21T03:00:00.000Z",
        "finishedAt": "2026-11-21T03:05:00.000Z",
        "error": null
      }
    }
  ],
  "paginationInfo": {
    "skip": 0,
    "limit": 10,
    "total": 1
  }
}
```

#### 400 Bad Request

Query params no válidos, por ejemplo un `taskName` que no existe.

#### 403 Forbidden

El usuario no es administrador.

---

## GET /task-runs/:id

Devuelve una ejecución con sus recuentos.

### Respuestas

#### 200 OK

Devuelve la ejecución (mismo formato que un elemento de [`GET /task-runs`](#get-task-runs)).

#### 403 Forbidden

El usuario no es administrador.

#### 404 Not Found

```json
{
  "statusCode": 404,
  "errorCode": "NOT FOUND ERROR",
  "message": "task run not found"
}
```

---

## GET /task-runs/:id/items

Lista los libros procesados en una ejecución, en el orden en que se procesaron.

### Query params

Admite [paginación](../index.md#paginacion) y estos filtros:

| Param     | Tipo              | Requerido | Descripción |
| --------- | ----------------- | --------- | ----------- |
| `outcome` | string \| string[] | No        | Solo los elementos con ese resultado (`updated`, `skipped`, `failed`). Se puede repetir: `?outcome=skipped&outcome=failed` |

### Respuestas

#### 200 OK

```json
{
  "results": [
    {
      "type": "task-run-items",
      "id": "01JDQ7T4A1R6Y3N8Z5D7W2C0QX",
      "attributes": {
        "runId": "01JDQ7T3K8P5W2M9X4C6V1B0NZ",
        "bookId": "01J9BM2ZQ4V7K8X1C3N5P6R7TS",
        "isbn": "9780306406157",
        "bookTitle": "El nombre de la rosa",
        "outcome": "updated",
        "reason": null,
        "changes": {
          "authors": ["Umberto Eco"],
          "cover": {
            "source": "google_books",
            "value": "aBcDeFgHiJk",
            "coverUrl": "http://books.google.com/books/content?id=aBcDeFgHiJk&printsec=frontcover&img=1&zoom=1"
          }
        },
        "userBooksModified": 2,
        "errorMessage": null,
        "createdAt": "2026-11-21T03:00:02.000Z"
      }
    },
    {
      "type": "task-run-items",
      "id": "01JDQ7T4B2S7Z4P9A6E8X3D1RY",
      "attributes": {
        "runId": "01JDQ7T3K8P5W2M9X4C6V1B0NZ",
        "bookId": "01J9BM3AR5W8L9Y2D4P6Q7S8UT",
        "isbn": "9788433920423",
        "bookTitle": "Un libro raro",
        "outcome": "skipped",
        "reason": "not_found_in_sources",
        "changes": { "authors": null, "cover": null },
        "userBooksModified": 0,
        "errorMessage": null,
        "createdAt": "2026-11-21T03:00:03.000Z"
      }
    }
  ],
  "paginationInfo": {
    "skip": 0,
    "limit": 10,
    "total": 2
  }
}
```

#### 400 Bad Request

Query params no válidos, por ejemplo un `outcome` que no existe.

#### 403 Forbidden

El usuario no es administrador.

#### 404 Not Found

La ejecución no existe (mismo error que en [`GET /task-runs/:id`](#get-task-runsid)).

---

## POST /task-runs

Lanza una tarea a mano, sin esperar a su programación. La tarea se ejecuta en segundo plano: la respuesta llega en cuanto la ejecución existe, con `status` `running`. Para seguir su avance, se consulta [`GET /task-runs/:id`](#get-task-runsid).

### Body

```json
{
  "taskName": "sync-books-from-sources"
}
```

| Campo      | Tipo   | Requerido | Descripción |
| ---------- | ------ | --------- | ----------- |
| `taskName` | string | Sí        | Tarea que se lanza (ver la tabla del principio) |

No se admite ningún otro campo.

### Respuestas

#### 202 Accepted

Devuelve la ejecución recién creada (mismo formato que un elemento de [`GET /task-runs`](#get-task-runs)), con `trigger` `manual`, `status` `running`, `finishedAt` `null` y todos los recuentos a `0`.

#### 400 Bad Request

Body no válido: falta `taskName`, no existe o hay campos de más.

#### 403 Forbidden

El usuario no es administrador.

#### 409 Conflict

La tarea ya tiene una ejecución en curso, lanzada por la programación o por otro administrador.

```json
{
  "statusCode": 409,
  "errorCode": "TASK ALREADY RUNNING",
  "message": "task sync-books-from-sources is already running"
}
```
