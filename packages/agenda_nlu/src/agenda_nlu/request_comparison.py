"""Compare the request challenger on development only, without fitting or activation."""
import torch
from .auto_pipeline import check, read, save
from .clock_integral import assess_turns
from .clock_challenger import DIAGNOSTICS, diagnose
from .clock_turn import refined, replace_creation, verified_decoder
from .curation import encode
from .integral_evaluation import ARTIFACTS, DOCS, choose, outcomes, panels, signature
from .integral_turn import components, predictors
from .pilot import digest
from .request_refinement import request_strategy


def run():
    prior = read(DOCS / 'EVIDENCIA-HORA-INTEGRAL.json')
    source = read(DOCS / 'EVIDENCIA-SISTEMA-HORA.json')
    items = panels()
    check(prior['components'], components())
    check(prior['panels_sha256'], digest(encode([items])))
    for report in (prior, source):
        for field in ('activated', 'test_evaluated', 'holdout_evaluated'):
            check(report[field], False)
    raw = verified_decoder(source, ARTIFACTS)
    fp, quant = (replace_creation(predictors(ARTIFACTS, int8=mode), raw) for mode in (False, True))
    before = outcomes(items, refined(fp), refined(quant))
    after = outcomes(items, request_strategy(fp), request_strategy(quant))
    comparison = choose(before, after)
    historical = choose(prior['results'], before)
    turns_before = assess_turns(quant, refined(quant), items)
    turns_after = assess_turns(quant, request_strategy(quant), items)
    clocks_before, clocks_after = diagnose(refined(quant)), diagnose(request_strategy(quant))
    left, right = request_strategy(fp), request_strategy(quant)
    clock_parity = all(signature(left[1](left[0], text)) == signature(right[1](right[0], text))
                       for text, _ in DIAGNOSTICS)
    if historical['regressions']:
        comparison['regressions'].append('historical_control')
    for key, passed in turns_before['batches'].items():
        if passed and not turns_after['batches'][key]:
            comparison['regressions'].append('batch/' + key)
    for key, failures in turns_before['failed_civil_indices'].items():
        if set(turns_after['failed_civil_indices'][key]) - set(failures):
            comparison['regressions'].append('civil/' + key)
    if any(a == 'clarification_required' and b != a for a, b in zip(
            turns_before['clock_turn_status'], turns_after['clock_turn_status'], strict=True)):
        comparison['regressions'].append('clock_turn')
    if any(a['exact_time'] and not b['exact_time'] for a, b in zip(clocks_before, clocks_after, strict=True)):
        comparison['regressions'].append('clock_exact_time')
    if not clock_parity:
        comparison['regressions'].append('clock_int8')
    if comparison['regressions']:
        comparison['preferred'] = 'incumbent'
    return dict(scope='Adaptive development only; no fitting, activation or blind evaluation.',
                components=components(), panels_sha256=digest(encode([items])),
                results=dict(before=before, after=after), comparison=comparison,
                historical_control=historical, turns_before=turns_before, turns_after=turns_after,
                clocks_before=clocks_before, clocks_after=clocks_after, clock_parity=clock_parity,
                test_evaluated=False, holdout_evaluated=False, activated=False, frozen=False)


if __name__ == '__main__':
    torch.set_num_threads(1)
    result = run()
    save(DOCS / 'EVIDENCIA-SOLICITUD-INTEGRAL.json', result)
    print(result['comparison'])
