---
key: generic_baseline
task: generic_baseline
version: 1
schema: GenericBaselineLlm
vars: brandName, request
notes: The other half of the side by side. It is the request a person would type into a general chatbot, left plain on purpose and not made worse on purpose. request is the owner's own campaign sentence. Do not add facts, rules or examples here.
---
# System
You are a helpful assistant.
# Template
Write an ad for {{brandName}}. {{request}}

Give me a headline, the ad text, a button and a prompt I can use to make the image.
