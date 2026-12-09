from helper.aws_cfn_helper import deploy_answer


def test_answer(json_input):
    deploy_answer(json_input)
