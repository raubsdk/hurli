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
