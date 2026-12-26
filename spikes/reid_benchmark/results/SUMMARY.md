| Dataset | Animals | Model | Top-1 | Top-5 | mAP | Sec/image | Device |
|---|---|---|---|---|---|---|---|
| cat-individuals | 509 | resnet50 | 87.82% | 94.7% | 64.36% | 0.08 | mps |
| cat-individuals | 509 | clip | 87.62% | 95.48% | 64.26% | 0.08 | mps |
| cat-individuals | 509 | dinov2-small | 92.34% | 98.62% | 73.86% | 0.06 | mps |
| cat-individuals | 509 | dinov2-base | 92.73% | 98.82% | 77.06% | 0.07 | mps |
| cat-individuals | 509 | avito-dinov2-small | 88.61% | 98.43% | 69.69% | 0.06 | mps |
| cat-individuals | 509 | random guess | 0.2% | 0.98% | – | – | – |
| dogfacenet | 1,393 | resnet50 | 73.65% | 87.01% | 55.42% | 0.01 | mps |
| dogfacenet | 1,393 | clip | 63.68% | 77.96% | 41.55% | 0.0 | mps |
| dogfacenet | 1,393 | dinov2-small | 86.65% | 94.76% | 71.32% | 0.01 | mps |
| dogfacenet | 1,393 | dinov2-base | 90.02% | 96.77% | 78.43% | 0.02 | mps |
| dogfacenet | 1,393 | avito-dinov2-small | 64.03% | 83.49% | 47.06% | 0.01 | mps |
| dogfacenet | 1,393 | random guess | 0.07% | 0.36% | – | – | – |
| hellostreetcat | 67 | resnet50 | 37.31% | 55.22% | 9.8% | 0.02 | mps |
| hellostreetcat | 67 | clip | 43.28% | 55.22% | 9.83% | 0.01 | mps |
| hellostreetcat | 67 | dinov2-small | 47.76% | 62.69% | 15.36% | 0.02 | mps |
| hellostreetcat | 67 | dinov2-base | 50.75% | 68.66% | 17.97% | 0.03 | mps |
| hellostreetcat | 67 | avito-dinov2-small | 41.79% | 67.16% | 16.59% | 0.02 | mps |
| hellostreetcat | 67 | random guess | 1.49% | 7.46% | – | – | – |

- avito-dinov2-small: fine-tuned for animal re-ID (PetFace, Dogs-World, LCW cats, web images); may have seen test animals, so treat its scores as optimistic
