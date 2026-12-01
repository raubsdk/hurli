# Request 1
GET https://api.example.com/v1/items/{{item_0}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 1
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 2
PUT https://api.example.com/v1/profile/2
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 2
email: {{email}}
newsletter: true
HTTP 204

# Request 3
DELETE https://api.example.com/v1/items/3
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 4
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 4
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_4: header "Location"

# Request 5
POST https://api.example.com/v1/items?trace=5
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-5
```json
{"name": "item 5", "tags": ["alpha", "beta"], "count": 5, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_5: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 5"

# Request 6
GET https://api.example.com/v1/items/{{item_5}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 6
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 7
PUT https://api.example.com/v1/profile/7
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 7
email: {{email}}
newsletter: true
HTTP 204

# Request 8
DELETE https://api.example.com/v1/items/8
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 9
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 9
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_9: header "Location"

# Request 10
POST https://api.example.com/v1/items?trace=10
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-10
```json
{"name": "item 10", "tags": ["alpha", "beta"], "count": 10, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_10: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 10"

# Request 11
GET https://api.example.com/v1/items/{{item_10}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 11
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 12
PUT https://api.example.com/v1/profile/12
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 12
email: {{email}}
newsletter: true
HTTP 204

# Request 13
DELETE https://api.example.com/v1/items/13
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 14
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 14
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_14: header "Location"

# Request 15
POST https://api.example.com/v1/items?trace=15
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-15
```json
{"name": "item 15", "tags": ["alpha", "beta"], "count": 15, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_15: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 15"

# Request 16
GET https://api.example.com/v1/items/{{item_15}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 16
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 17
PUT https://api.example.com/v1/profile/17
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 17
email: {{email}}
newsletter: true
HTTP 204

# Request 18
DELETE https://api.example.com/v1/items/18
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 19
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 19
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_19: header "Location"

# Request 20
POST https://api.example.com/v1/items?trace=20
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-20
```json
{"name": "item 20", "tags": ["alpha", "beta"], "count": 20, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_20: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 20"

# Request 21
GET https://api.example.com/v1/items/{{item_20}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 21
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 22
PUT https://api.example.com/v1/profile/22
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 22
email: {{email}}
newsletter: true
HTTP 204

# Request 23
DELETE https://api.example.com/v1/items/23
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 24
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 24
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_24: header "Location"

# Request 25
POST https://api.example.com/v1/items?trace=25
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-25
```json
{"name": "item 25", "tags": ["alpha", "beta"], "count": 25, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_25: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 25"

# Request 26
GET https://api.example.com/v1/items/{{item_25}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 26
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 27
PUT https://api.example.com/v1/profile/27
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 27
email: {{email}}
newsletter: true
HTTP 204

# Request 28
DELETE https://api.example.com/v1/items/28
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 29
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 29
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_29: header "Location"

# Request 30
POST https://api.example.com/v1/items?trace=30
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-30
```json
{"name": "item 30", "tags": ["alpha", "beta"], "count": 30, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_30: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 30"

# Request 31
GET https://api.example.com/v1/items/{{item_30}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 31
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 32
PUT https://api.example.com/v1/profile/32
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 32
email: {{email}}
newsletter: true
HTTP 204

# Request 33
DELETE https://api.example.com/v1/items/33
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 34
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 34
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_34: header "Location"

# Request 35
POST https://api.example.com/v1/items?trace=35
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-35
```json
{"name": "item 35", "tags": ["alpha", "beta"], "count": 35, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_35: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 35"

# Request 36
GET https://api.example.com/v1/items/{{item_35}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 36
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 37
PUT https://api.example.com/v1/profile/37
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 37
email: {{email}}
newsletter: true
HTTP 204

# Request 38
DELETE https://api.example.com/v1/items/38
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 39
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 39
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_39: header "Location"

# Request 40
POST https://api.example.com/v1/items?trace=40
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-40
```json
{"name": "item 40", "tags": ["alpha", "beta"], "count": 40, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_40: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 40"

# Request 41
GET https://api.example.com/v1/items/{{item_40}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 41
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 42
PUT https://api.example.com/v1/profile/42
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 42
email: {{email}}
newsletter: true
HTTP 204

# Request 43
DELETE https://api.example.com/v1/items/43
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 44
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 44
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_44: header "Location"

# Request 45
POST https://api.example.com/v1/items?trace=45
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-45
```json
{"name": "item 45", "tags": ["alpha", "beta"], "count": 45, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_45: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 45"

# Request 46
GET https://api.example.com/v1/items/{{item_45}}
Accept: application/json
X-API-Key: {{api_key}}
[Query]
limit: 20
page: 46
filter: status:active
HTTP 200
[Asserts]
status == 200
jsonpath "$.items" count > 0
jsonpath "$.items[0].id" exists
duration < 1000

# Request 47
PUT https://api.example.com/v1/profile/47
Content-Language: en
#~ X-Debug: true
[Form]
name: Person 47
email: {{email}}
newsletter: true
HTTP 204

# Request 48
DELETE https://api.example.com/v1/items/48
[BasicAuth]
{{user}}: {{password}}
HTTP *
[Asserts]
status < 500

# Request 49
POST https://api.example.com/v1/uploads
Authorization: Bearer {{token}}
[Multipart]
title: Upload 49
file: file,data.bin; application/octet-stream
HTTP 201
[Captures]
upload_49: header "Location"

# Request 50
POST https://api.example.com/v1/items?trace=50
Accept: application/json
Authorization: Bearer {{token}}
X-Request-Id: req-50
```json
{"name": "item 50", "tags": ["alpha", "beta"], "count": 50, "owner": "{{user_id}}"}
```
HTTP 201
[Captures]
item_50: jsonpath "$.id"
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.name" == "item 50"
