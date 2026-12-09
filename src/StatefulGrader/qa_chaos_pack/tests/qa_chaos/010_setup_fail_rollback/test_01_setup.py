from helper.aws_cfn_helper import deploy_setup


def test_setup(json_input):
    deploy_setup(json_input)
