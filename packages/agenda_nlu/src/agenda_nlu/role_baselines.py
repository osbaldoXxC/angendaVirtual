"""Classic intent baselines against the verified roles INT8 development model.

Weak validation agreement is descriptive, not an independent evaluation, a
production quality claim, or an authorization decision.
"""
from collections import Counter

from threadpoolctl import threadpool_limits

from .auto_pipeline import check, read, save
from .baselines import IntentBaseline, IntentBaselineConfig, IntentTrainingExample
from .context_training import DOCS, development
from .owner_approval import local_directory
from .subword_turn import load_predictor


def metrics(gold, predicted):
    if not gold or len(gold) != len(predicted):
        raise ValueError('Expected paired nonempty validation predictions')
    support = Counter(gold)
    correct = Counter(g for g,p in zip(gold,predicted,strict=True) if g == p)
    oos = support['OUT_OF_SCOPE']
    in_scope = len(gold)-oos
    false_rejection = sum(g != 'OUT_OF_SCOPE' and p == 'OUT_OF_SCOPE'
                          for g,p in zip(gold,predicted,strict=True))
    false_acceptance = sum(g == 'OUT_OF_SCOPE' and p != 'OUT_OF_SCOPE'
                           for g,p in zip(gold,predicted,strict=True))
    return dict(total=len(gold), correct=sum(correct.values()),
                accuracy=sum(correct.values())/len(gold),
                by_intent={label:dict(support=count,correct=correct[label],recall=correct[label]/count)
                           for label,count in sorted(support.items())},
                false_rejection=dict(count=false_rejection,support=in_scope,
                                     rate=false_rejection/in_scope if in_scope else None),
                false_acceptance_oos=dict(count=false_acceptance,support=oos,
                                          rate=false_acceptance/oos if oos else None))


def compare(root, model):
    rows = development(root, model)
    if any(row.split not in ('train','validation') for row in rows):
        raise ValueError('Only development records are allowed')
    train = [row for row in rows if row.split == 'train']
    valid = [row for row in rows if row.split == 'validation']
    check(len(train), model['train_count'])
    check(len(valid), model['validation_count'])
    examples = [IntentTrainingExample('train',row.text,row.intent) for row in train]
    texts = [row.text for row in valid]
    gold = [row.intent for row in valid]
    directory, infer = load_predictor(root, model, int8=True)
    with threadpool_limits(limits=1):
        reports = {}
        for n,c in ((1,1.),(2,4.)):
            config = IntentBaselineConfig(1,n,1,12000,True,'l2',c,200,'lbfgs',505)
            baseline = IntentBaseline(config)
            baseline.fit_train(examples)
            reports[f'tfidf_ngram_{n}_c_{c:g}'] = metrics(gold,baseline.predict(texts))
        predictions = []
        for text in texts:
            result = infer(directory,text)
            if result.get('status') != 'experimental_candidate' or not isinstance(result.get('intent'),str):
                raise ValueError('Invalid INT8 prediction')
            predictions.append(result['intent'])
        reports['pytorch_export_int8'] = metrics(gold,predictions)
    return dict(scope='Weak validation agreement on development data; not independent or official evaluation.',
                seed=505, cpu_threads=1, training_count=len(train), validation_count=len(valid),
                input_sha256=model['input_sha256'], validation_sha256=model['validation_sha256'],
                model_directory=model['directory'], int8_sha256=model['artifacts']['intent.int8.onnx'],
                comparisons=reports)


def main():
    evidence = read(DOCS/'EVIDENCIA-ROLES-CITADOS.json')
    report = compare(local_directory()/'weak', evidence['development'])
    save(DOCS/'EVIDENCIA-CLASICOS-ROLES.json',report)
    print('Comparación agregada guardada:', report['validation_count'], 'ejemplos de validación')


if __name__ == '__main__':
    main()
