from pathlib import Path
root = Path('C:/HSE/ma-hse')
schema = (root / 'prisma/schema.prisma').read_text(encoding='utf-8')
schema = schema.replace('provider = "prisma-client-js"', 'provider = "prisma-client-js"\n  output = "C:/HSE/outputs/training-prisma-client"', 1)
Path('C:/HSE/outputs/training-schema.prisma').write_text(schema, encoding='utf-8')
