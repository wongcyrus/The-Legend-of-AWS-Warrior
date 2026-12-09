from helper.aws_cfn_helper import wait_setup_ready


def test_ready(json_input):
    wait_setup_ready(json_input)
