# Интеграция `om24-nomenclature` с 1С

Базовый URL сервиса: `https://nomenclature.37-60-246-45.nip.io`  
Авторизация для всех запросов со стороны 1С (обязательный HTTP-заголовок):

`x-1c-token: <ONE_C_SECRET>`  
*(также поддерживаются `x-api-key: <ONE_C_SECRET>` или `Authorization: Bearer <ONE_C_SECRET>`)*

---

## 1. Забор новых товаров по таймеру 1С (с авто-архивацией)

Аналогично Прайс-ассистенту (`/api/1c/exchange/pull-prices`): карточки накапливаются в статусе `ready_for_1c`. Когда 1С обращается по расписанию к этому эндпоинту, сервис **атомарно в транзакции** отдаёт все готовые товары и **сразу переводит их в архив (`status = archived`, заполняются `pulledAt` и `pullBatchId`)**.

При следующем запуске таймера 1С повторно эти товары **никогда не получит** — дублей при повторной загрузке не будет.

**Endpoint (JSON, по умолчанию):**  
`GET https://nomenclature.37-60-246-45.nip.io/api/1c/exchange/pull-products`  
*(допускается также `POST` на этот же URL)*

**Ответ при наличии новых товаров (`200 OK`):**
```json
{
  "ok": true,
  "batchId": "pull_7b1f...",
  "pulledAt": "2026-12-17T15:10:00.000Z",
  "count": 1,
  "items": [
    {
      "id": 42,
      "status": "archived",
      "name": "Клей-олівець Economix 21 г PVA E41204",
      "fullName1C": "Клей-олівець Economix, 21 г, PVA, E41204",
      "nameUk": "Клей-олівець Economix 21 г PVA E41204",
      "nameRu": "Клей-карандаш Economix 21 г PVA E41204",
      "brand": "Economix",
      "countryOfOrigin": "Україна",
      "article": "E41204",
      "manufacturerSku": "E41204",
      "barcode": "4044572412041",
      "barcodes": ["4044572412041"],
      "category1C": "Канцтовары / Офисные принадлежности",
      "nomenclatureType": "Товар",
      "assortimentType": "Прайс",
      "unit": "шт",
      "packQty": 1,
      "packUnit": "уп (24 шт)",
      "orderMultiple": 1,
      "boxQty": 24,
      "priceIn": 14.5,
      "priceSite": 24.9,
      "vatRate": "20%",
      "uktzed": "3506 10 00 90",
      "dk021": "24911200-5",
      "weightKg": 0.032,
      "dimensions": { "length": 105, "width": 25, "depth": 25, "unit": "мм", "formatted": "105×25×25 мм" },
      "imageUrl": "https://nomenclature.37-60-246-45.nip.io/api/images/....jpg",
      "descriptionUk": "...",
      "descriptionRu": "...",
      "applicationHtml": "<ul><li>...</li></ul>",
      "characteristicsHtml": "<table>...</table>",
      "attributes": [
        { "nameUk": "Вага", "nameRu": "Вес", "valueUk": "21 г", "valueRu": "21 г" }
      ],
      "siteFlags": {
        "inStock": true,
        "onOrder": false,
        "bestseller": false,
        "wholesaleCheaper": false,
        "nicePrice": false,
        "prof": false
      },
      "createdByEmail": "manager@officem.com.ua",
      "createdByName": "Мария Черепанова",
      "createdAt": "2026-12-17T15:05:00.000Z",
      "pulledAt": "2026-12-17T15:10:00.000Z",
      "pullBatchId": "pull_7b1f..."
    }
  ]
}
```

**Ответ, если новых товаров нет (`200 OK`):**
```json
{
  "ok": true,
  "batchId": null,
  "pulledAt": "2026-12-17T15:15:00.000Z",
  "count": 0,
  "items": []
}
```

**Вариант в XML (если 1С удобнее XML):**  
`GET https://nomenclature.37-60-246-45.nip.io/api/1c/exchange/pull-products?format=xml`  
*(возвращает `<NomenclatureImport>` и также архивирует забранные карточки; заголовки ответа содержат `X-1C-Count` и `X-1C-Batch-Id`).*

---

## 2. Вспомогательные эндпоинты для 1С

- **Предпросмотр очереди без архивации (read-only):**  
  `GET /api/1c/pending` → возвращает JSON-массив карточек в `ready_for_1c`, **не** меняя их статус.
- **Откат пакета в очередь (если 1С упала при записи после получения ответа):**  
  `POST /api/1c/exchange/requeue`  
  Тело: `{ "batchId": "pull_..." }` (или `{ "ids": [42, 43] }`) → возвращает указанные карточки обратно в `ready_for_1c`.
- **Подтверждение успешной загрузки в 1С (куда 1С шлёт ответ, когда всё зашло):**  
  `POST https://nomenclature.37-60-246-45.nip.io/api/1c/confirm`  
  Один товар:
  ```json
  { "id": 42, "code1C": "000039120" }
  ```
  Или сразу пакетом:
  ```json
  {
    "items": [
      { "id": 42, "code1C": "000039120" },
      { "id": 43, "code1C": "000039121" }
    ]
  }
  ```
  После вызова статус карточки переводится в `synced_1c`, а присвоенный код 1С сохраняется в системе. *(Параметр `code1C` желателен, но необязателен — статус всё равно обновится).*

> **Временный тестовый режим (`TEMPORARY_1C_PRESERVE_QUEUE`):** сейчас товары **ни при каких обстоятельствах не удаляются и не убираются из очереди 1С** — ни при вызове `/api/1c/exchange/pull-products` (даже с `?archive=1`), ни при вызове `POST /api/1c/confirm` (эндпоинт отвечает `200 OK`, но оставляет статус `ready_for_1c`). Тестовые товары можно забирать и подтверждать сколько угодно раз; когда дадите команду — отменим это временное правило.
- **Синхронизация полного справочника из 1С (альтернатива синку из Канбана закупок):**  
  `POST /api/1c/sync-catalog`
