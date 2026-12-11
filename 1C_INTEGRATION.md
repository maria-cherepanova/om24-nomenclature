# Интеграция `om24-nomenclature` с 1С

Сервис: `https://nomenclature.37-60-246-45.nip.io`

## 1. Выгрузка полного справочника 1С в сервис (для антидублей)

**Endpoint:** `POST /api/1c/sync-catalog`  
**Заголовок (обязательно для всех эндпоинтов `/api/1c/sync-catalog`, `/api/1c/pending`, `/api/1c/confirm`):** `x-1c-token: <ONE_C_SECRET>`

```json
{
  "items": [
    {
      "code1C": "000000550",
      "name": "Клей-карандаш, (15г), E41203",
      "article": "E41203",
      "barcode": "4044572412034",
      "barcodes": ["4044572412034"],
      "unit": "шт",
      "category": "Канцтовары / Офисные принадлежности",
      "assortimentType": "Прайс",
      "vatRate": "20%",
      "uktzed": "3506 10 00 90"
    }
  ]
}
```

## 2. Получение очереди новых карточек из CRM в 1С

**Endpoint:** `GET /api/1c/pending`  
Возвращает JSON-массив карточек со статусом `ready_for_1c`:
- `id` — внутренний ID заявки в CRM
- `name`, `fullName1C` — рабочее и стандартизированное наименование
- `brand`, `article`, `barcode`
- `unit`, `packUnit`, `packQty`
- `vatRate`, `category1C`, `nomenclatureType`, `uktzed`, `dk021`, `weightKg`

## 3. Подтверждение создания карточки в 1С

**Endpoint:** `POST /api/1c/confirm`
```json
{
  "id": 15,
  "code1C": "000039120"
}
```
После вызова статус карточки в CRM переводится в `synced_1c`, а присвоенный `code1C` сохраняется в таблице.

## 4. Ручная / полуавтоматическая выгрузка без доработки 1С

- **Excel (`.xlsx`):** `GET /api/products/export/xlsx?status=ready_for_1c`
- **XML (UTF-8):** `GET /api/products/export/xml?status=ready_for_1c`
